// A project is a folder: config.json + series/ + episodes/EPxx/ + a copy of the drama.py engine.
// studio.json in that folder holds the app's own data (idea, options, budget, money spent).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ENGINE, PROJECTS_DIR, epName, readJson, readText, slugify, writeJson } from './util.js';

export const LANGUAGES = {
  en: 'English',
  hi: 'Hindi',
  ne: 'Nepali',
  bn: 'Bengali',
  mr: 'Marathi',
  ta: 'Tamil',
  te: 'Telugu',
  ur: 'Urdu',
  es: 'Spanish',
  pt: 'Portuguese',
  id: 'Indonesian',
  ar: 'Arabic',
};

// Video quality presets for Veo on Vertex. Prices are rough USD per second of video; check Google's pricing page.
export const QUALITY = {
  lite: { label: 'Lite (cheapest)', model: 'veo-3.1-lite-generate-001', price: { silent: 0.03, with_audio: 0.05 } },
  fast: { label: 'Fast', model: 'veo-3.1-fast-generate-001', price: { silent: 0.1, with_audio: 0.15 } },
  standard: { label: 'Standard (best)', model: 'veo-3.1-generate-001', price: { silent: 0.2, with_audio: 0.4 } },
};

export const VOICES = [
  'Kore', 'Puck', 'Charon', 'Zephyr', 'Fenrir', 'Aoede', 'Leda', 'Orus', 'Callirrhoe', 'Autonoe',
  'Enceladus', 'Iapetus', 'Umbriel', 'Algieba', 'Despina', 'Erinome', 'Algenib', 'Rasalgethi',
  'Laomedeia', 'Achernar', 'Alnilam', 'Schedar', 'Gacrux', 'Pulcherrima', 'Achird',
  'Zubenelgenubi', 'Vindemiatrix', 'Sadachbia', 'Sadaltager', 'Sulafat',
];

// Per-language dialogue modes:
// speak     Veo makes this language's own clips and speaks the lines (real lip sync). Video cost per language.
// dub       Reuse a speaking language's clips, mute their speech, add this language's AI voices. Voice cost only.
// voiceover One shared set of silent clips for all voice-over languages, plus AI voices. Video paid once.
export const MODES = ['speak', 'dub', 'voiceover'];

/** Mode of every selected language, including projects made before per-language modes existed. */
export function langModes(o) {
  const legacy = o.dialogue_mode === 'voiceover' ? 'voiceover' : 'speak';
  return Object.fromEntries(o.languages.map((l) => [l, MODES.includes(o.lang_modes?.[l]) ? o.lang_modes[l] : legacy]));
}

/** The speaking language whose clips dubbed languages reuse (the first speaking one). */
export function dubSource(o) {
  const m = langModes(o);
  return o.languages.find((l) => m[l] === 'speak') || null;
}

/** Folder of the clips a language is assembled from, and its finished file name. */
export function langMedia(o, lang, epname) {
  const mode = langModes(o)[lang];
  if (mode === 'speak') return { mode, clips: `clips_speak_${lang}`, final: `${epname}_final_${lang}_v2.mp4` };
  if (mode === 'dub') return { mode, clips: `clips_speak_${dubSource(o)}`, final: `${epname}_final_${lang}_dub.mp4`, from: dubSource(o) };
  return { mode, clips: 'clips', final: `${epname}_final_${lang}.mp4` };
}

export const DEFAULT_OPTIONS = {
  episode_count: 10,
  episode_seconds: 60,
  languages: ['en'],
  quality: 'lite',
  resolution: '720p',
  image_size: '2K',
  // How each language gets its dialogue (see MODES). Languages not listed default to 'speak'.
  lang_modes: { en: 'speak' },
  ambient_sound: false, // sound effects in the shared silent clips used by voice-over languages
  style: 'Cinematic vertical short drama, photorealistic, warm natural light, shallow depth of field, rich colour grade.',
};

/** Check and clean options sent from the browser. Returns { options } or { error }. */
export function cleanOptions(input = {}, base = DEFAULT_OPTIONS) {
  const o = { ...base };
  const n = Number(input.episode_count ?? o.episode_count);
  if (!Number.isInteger(n) || n < 1 || n > 100) return { error: 'Episodes: a whole number from 1 to 100.' };
  o.episode_count = n;
  const secs = Number(input.episode_seconds ?? o.episode_seconds);
  if (![30, 60, 90, 120].includes(secs)) return { error: 'Episode length must be 30, 60, 90 or 120 seconds.' };
  o.episode_seconds = secs;
  const langs = Array.isArray(input.languages) ? input.languages : o.languages;
  const good = [...new Set(langs)].filter((l) => LANGUAGES[l]);
  if (!good.length) return { error: 'Pick at least one language.' };
  o.languages = good;
  if (input.quality != null) {
    if (!QUALITY[input.quality]) return { error: 'Unknown quality.' };
    o.quality = input.quality;
  }
  if (input.resolution != null) {
    if (!['720p', '1080p'].includes(input.resolution)) return { error: 'Resolution must be 720p or 1080p.' };
    o.resolution = input.resolution;
  }
  if (input.image_size != null) {
    if (!['1K', '2K'].includes(input.image_size)) return { error: 'Image size must be 1K or 2K.' };
    o.image_size = input.image_size;
  }
  if (input.lang_modes != null) {
    if (typeof input.lang_modes !== 'object') return { error: 'Bad language modes.' };
    o.lang_modes = {};
    for (const l of o.languages) {
      const m = input.lang_modes[l] ?? 'speak';
      if (!MODES.includes(m)) return { error: `Unknown mode for ${LANGUAGES[l]}.` };
      o.lang_modes[l] = m;
    }
    delete o.dialogue_mode;
  } else {
    o.lang_modes = langModes(o);
    delete o.dialogue_mode;
  }
  const modes = langModes(o);
  if (o.languages.some((l) => modes[l] === 'dub') && !o.languages.some((l) => modes[l] === 'speak')) {
    return { error: 'Dubbing reuses the video of a language that speaks on screen: set at least one language to "Speaks on screen".' };
  }
  if (input.ambient_sound != null) o.ambient_sound = !!input.ambient_sound;
  if (typeof input.style === 'string' && input.style.trim()) o.style = input.style.trim().slice(0, 600);
  return { options: o };
}

/** The config.json drama.py reads, built from the project's options. */
export function buildConfig(title, o, vertexProject) {
  const q = QUALITY[o.quality];
  return {
    series_title: title,
    languages: o.languages,
    language_names: Object.fromEntries(o.languages.map((l) => [l, LANGUAGES[l]])),
    episode_count: o.episode_count,
    episode_seconds: o.episode_seconds,
    aspect_ratio: '9:16',
    style: o.style,
    backend: 'vertex',
    vertex_project: vertexProject || 'YOUR_PROJECT_ID',
    vertex_image_model: 'gemini-nano-banana-3',
    vertex_image_location: 'global',
    vertex_video_model: q.model,
    vertex_video_location: 'us-central1',
    vertex_video_resolution: o.resolution,
    vertex_video_audio: !!o.ambient_sound,
    vertex_video_durations: [4, 6, 8],
    vertex_tts_model: 'gemini-3.8-flash-lite-tts',
    vertex_tts_location: 'global',
    vertex_price_per_video_second_usd: q.price,
    image_model: 'gemini-nano-banana-3',
    image_size: o.image_size,
    video_model: 'gemini-omni-1.2-flash',
    video_resolution: o.resolution,
    video_speaks_dialogue: Object.values(langModes(o)).includes('speak'),
    tts_model: 'gemini-3.8-flash-lite-tts',
    default_voice: 'Kore',
    api_revision: '2026-05-20',
    output_width: 1080,
    output_height: 1920,
    clip_audio_volume_under_voice: 0.35,
    price_per_image_usd: 0.0504,
    price_per_video_second_usd: 0.07,
    price_per_1k_voice_chars_usd: 0.02,
  };
}

// ---------------------------------------------------------------- folders and files
const ID_RE = /^[a-z0-9][a-z0-9-]{0,60}$/;

export function projectDir(id) {
  if (!ID_RE.test(String(id))) return null;
  const d = path.join(PROJECTS_DIR, id);
  return fs.existsSync(path.join(d, 'studio.json')) ? d : null;
}

export const files = (d) => ({
  studio: path.join(d, 'studio.json'),
  config: path.join(d, 'config.json'),
  bible: path.join(d, 'series', 'bible.md'),
  outline: path.join(d, 'series', 'outline.json'),
  characters: path.join(d, 'series', 'characters.json'),
  refs: path.join(d, 'series', 'refs'),
  episode: (n) => path.join(d, 'episodes', epName(n)),
  shots: (n) => path.join(d, 'episodes', epName(n), 'shots.json'),
});

export const loadStudio = (d) => readJson(files(d).studio);
export const saveStudio = (d, s) => writeJson(files(d).studio, s);
export const loadConfig = (d) => readJson(files(d).config, {});

/** Keep the project's engine copy in step with the app's (drama.py finds config.json next to itself). */
export function syncEngine(d) {
  const target = path.join(d, 'drama.py');
  const src = fs.readFileSync(ENGINE);
  if (!fs.existsSync(target) || !fs.readFileSync(target).equals(src)) fs.writeFileSync(target, src);
}

export function createProject({ idea, title, options, budget, vertexProject }) {
  const name = (title || '').trim() || String(idea).trim().split(/\s+/).slice(0, 6).join(' ');
  let id = slugify(name);
  if (fs.existsSync(path.join(PROJECTS_DIR, id))) id = `${id.slice(0, 33)}-${crypto.randomBytes(3).toString('hex')}`;
  const d = path.join(PROJECTS_DIR, id);
  fs.mkdirSync(path.join(d, 'series', 'refs'), { recursive: true });
  fs.mkdirSync(path.join(d, 'episodes'), { recursive: true });
  writeJson(files(d).config, buildConfig(name, options, vertexProject));
  saveStudio(d, {
    id,
    title: name,
    idea: String(idea).trim(),
    options,
    budget_usd: budget,
    spent_usd: 0,
    created: new Date().toISOString(),
    updated: new Date().toISOString(),
  });
  syncEngine(d);
  return id;
}

/** Re-write config.json after options or settings change (keeps any manual price edits). */
export function refreshConfig(d, vertexProject) {
  const st = loadStudio(d);
  const old = loadConfig(d);
  const next = buildConfig(st.title, st.options, vertexProject || old.vertex_project);
  next.price_per_image_usd = old.price_per_image_usd ?? next.price_per_image_usd;
  next.price_per_1k_voice_chars_usd = old.price_per_1k_voice_chars_usd ?? next.price_per_1k_voice_chars_usd;
  writeJson(files(d).config, next);
}

export function listProjects() {
  if (!fs.existsSync(PROJECTS_DIR)) return [];
  return fs
    .readdirSync(PROJECTS_DIR)
    .map((id) => projectDir(id))
    .filter(Boolean)
    .map((d) => summary(d))
    .sort((a, b) => (b.updated || '').localeCompare(a.updated || ''));
}

const exists = (p) => fs.existsSync(p);
const count = (dir, ids, ext) => ids.filter((id) => exists(path.join(dir, `${id}${ext}`))).length;

export function readEpisode(d, n) {
  return readJson(files(d).shots(n));
}

/** Everything the dashboard shows about one project, read from the files on disk. */
export function projectState(d) {
  const st = loadStudio(d);
  const f = files(d);
  const o = st.options;
  const outline = readJson(f.outline, null);
  const chars = readJson(f.characters, { characters: [] }).characters || [];
  const episodes = [];
  for (let n = 1; n <= o.episode_count; n++) {
    const ep = readEpisode(d, n);
    const dir = f.episode(n);
    const shots = ep?.shots || [];
    const ids = shots.map((s) => s.id);
    const row = {
      n,
      name: epName(n),
      title: ep?.title || outline?.outline?.find((x) => x.episode === n)?.title || '',
      written: shots.length > 0,
      shots: shots.length,
      seconds: shots.reduce((a, s) => a + Number(s.duration || 0), 0),
      images: count(path.join(dir, 'images'), ids, '.png'),
      clips: {},
      finals: {},
    };
    for (const lang of o.languages) {
      const m = langMedia(o, lang, epName(n));
      row.clips[lang] = count(path.join(dir, m.clips), ids, '.mp4');
      row.finals[lang] = exists(path.join(dir, m.final)) ? `episodes/${epName(n)}/${m.final}` : null;
    }
    episodes.push(row);
  }
  return {
    ...st,
    modes: langModes(o),
    dubSource: dubSource(o),
    hasBible: exists(f.bible),
    outline: outline?.outline || [],
    characters: chars.map((c) => ({ ...c, ref: exists(path.join(f.refs, `${c.id}.png`)) ? `series/refs/${c.id}.png` : null })),
    episodes,
  };
}

function summary(d) {
  const s = projectState(d);
  const total = s.episodes.length;
  const written = s.episodes.filter((e) => e.written).length;
  const finished = s.episodes.filter((e) => Object.values(e.finals).every(Boolean) && e.written).length;
  return {
    id: s.id,
    title: s.title,
    idea: s.idea,
    updated: s.updated,
    options: s.options,
    spent_usd: s.spent_usd,
    budget_usd: s.budget_usd,
    stage: !s.hasBible ? 'Story' : !s.characters.length ? 'Characters' : written < total ? 'Writing episodes'
      : finished === total ? 'Done' : s.episodes.some((e) => e.images) ? 'Filming' : 'Ready to film',
    episodes: total,
    written,
    finished,
    poster: s.episodes.find((e) => e.images)?.name ? `episodes/${s.episodes.find((e) => e.images).name}/images/S01.png` : null,
  };
}

export function touch(d) {
  const st = loadStudio(d);
  st.updated = new Date().toISOString();
  saveStudio(d, st);
}

/** Add money spent to the project's running total (called after each paid step succeeds). */
export function addSpend(d, usd) {
  const st = loadStudio(d);
  st.spent_usd = Math.round(((st.spent_usd || 0) + usd) * 10000) / 10000;
  st.updated = new Date().toISOString();
  saveStudio(d, st);
}

export const bibleText = (d) => readText(files(d).bible);

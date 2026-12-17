// Free finishing steps after episodes are assembled (ffmpeg only, nothing sent to Google):
// 1. Label: put the project's label (logo + name, drawn as a PNG by the browser) on every finished episode.
// 2. Full series: join every finished episode of a language into one video, with joined subtitles.
// Results go to <project>/exports/. The engine's own finished files are never changed.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { files, langMedia, loadStudio } from './projects.js';
import { epName, readJson, run, writeJson } from './util.js';

export const POSITIONS = ['top-left', 'top-center', 'top-right', 'bottom-left', 'bottom-center', 'bottom-right', 'custom'];
const DEFAULTS = { enabled: false, text: '', position: 'top-left', x: 5, y: 5, size: 9, opacity: 0.9, backdrop: true };
const IMG_TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/svg+xml': 'svg' };
const MAX_PNG = 4 * 1024 * 1024;
const MAX_LOGO = 5 * 1024 * 1024;

const brandDir = (d) => path.join(d, 'branding');
const brandFile = (d) => path.join(brandDir(d), 'branding.json');
export const exportsDir = (d) => path.join(d, 'exports');
const labelPng = (d, n, perEpisode) => path.join(brandDir(d), perEpisode ? `label_${epName(n)}.png` : 'label.png');
const mtime = (f) => {
  try {
    return fs.statSync(f).mtimeMs;
  } catch {
    return 0;
  }
};

export function getBranding(d) {
  const b = { ...DEFAULTS, ...readJson(brandFile(d), {}) };
  const logo = b.logo && fs.existsSync(path.join(brandDir(d), b.logo.file)) ? b.logo : null;
  return { ...b, logo, perEpisode: /\{(ep|title)\}/.test(b.text), hasLabel: !!(logo || b.text) };
}

/** The saved logo as a data URL, so the browser can redraw the label (an SVG shown in <img> runs no scripts). */
export function logoDataUrl(d) {
  const b = getBranding(d);
  if (!b.logo) return null;
  const mime = Object.keys(IMG_TYPES).find((m) => IMG_TYPES[m] === b.logo.file.split('.').pop());
  return `data:${mime};base64,${fs.readFileSync(path.join(brandDir(d), b.logo.file)).toString('base64')}`;
}

function decodeDataUrl(s, max) {
  const m = /^data:([\w/+.-]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(String(s || ''));
  if (!m || !IMG_TYPES[m[1]]) return null;
  const buf = Buffer.from(m[2], 'base64');
  if (!buf.length || buf.length > max) return null;
  return { mime: m[1], buf };
}

const isPng = (buf) => buf.length > 24 && buf.readUInt32BE(0) === 0x89504e47 && buf.toString('ascii', 12, 16) === 'IHDR';
const pngSize = (file) => {
  const b = fs.readFileSync(file);
  return isPng(b) ? { w: b.readUInt32BE(16), h: b.readUInt32BE(20) } : null;
};

/**
 * Save label settings from the browser. body: { enabled, text, position, size, opacity, backdrop,
 * logo: {name, data} | null (remove) | undefined (keep), labels: { all: pngDataUrl } or { EP01: pngDataUrl, ... } }.
 */
export function saveBranding(d, body = {}, episodeCount = 1) {
  const old = getBranding(d);
  const b = {
    enabled: !!body.enabled,
    text: String(body.text ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, 80),
    position: POSITIONS.includes(body.position) ? body.position : DEFAULTS.position,
    size: Math.min(25, Math.max(4, Number(body.size) || DEFAULTS.size)),
    opacity: Math.min(1, Math.max(0.2, Number(body.opacity) || DEFAULTS.opacity)),
    backdrop: !!body.backdrop,
    // Custom placement: the label's top-left corner as % of the video width (x) and height (y).
    x: Math.min(100, Math.max(0, Number(body.x ?? DEFAULTS.x) || 0)),
    y: Math.min(100, Math.max(0, Number(body.y ?? DEFAULTS.y) || 0)),
    logo: old.logo ? { file: old.logo.file, name: old.logo.name } : null,
  };
  let newLogo = null;
  if (body.logo && body.logo.data) {
    newLogo = decodeDataUrl(body.logo.data, MAX_LOGO);
    if (!newLogo) return { error: 'The logo must be a PNG, JPG, WebP or SVG image under 5 MB.' };
  }
  const removeLogo = body.logo === null || !!newLogo;
  const willHaveLogo = removeLogo ? !!newLogo : !!b.logo;
  const hasLabel = willHaveLogo || !!b.text;
  if (b.enabled && !hasLabel) return { error: 'Add a logo or a name for the label first.' };
  // Label pictures drawn by the browser: one for all episodes, or one per episode when the name has {ep}/{title}.
  const perEpisode = /\{(ep|title)\}/.test(b.text);
  const labels = body.labels && typeof body.labels === 'object' ? body.labels : {};
  const want = perEpisode ? Array.from({ length: episodeCount }, (_, i) => epName(i + 1)) : ['all'];
  const pngs = {};
  if (hasLabel) {
    for (const k of want) {
      const img = decodeDataUrl(labels[k], MAX_PNG);
      if (!img || img.mime !== 'image/png' || !isPng(img.buf)) return { error: `The label picture for ${k === 'all' ? 'the episodes' : k} is missing. Reload the page and save again.` };
      pngs[k] = img.buf;
    }
  }
  // Everything checked: now write.
  fs.mkdirSync(brandDir(d), { recursive: true });
  if (removeLogo) {
    for (const f of fs.readdirSync(brandDir(d))) if (f.startsWith('logo.')) fs.rmSync(path.join(brandDir(d), f));
    b.logo = null;
  }
  if (newLogo) {
    const file = `logo.${IMG_TYPES[newLogo.mime]}`;
    fs.writeFileSync(path.join(brandDir(d), file), newLogo.buf);
    b.logo = { file, name: String(body.logo.name || file).replace(/[^\w .()-]/g, '').slice(0, 120) || file };
  }
  for (const f of fs.readdirSync(brandDir(d))) if (/^label(_EP\d+)?\.png$/.test(f)) fs.rmSync(path.join(brandDir(d), f));
  {
    for (const [k, buf] of Object.entries(pngs)) fs.writeFileSync(k === 'all' ? labelPng(d) : path.join(brandDir(d), `label_${k}.png`), buf);
  }
  writeJson(brandFile(d), b);
  return { branding: getBranding(d) };
}

async function probe(file) {
  const r = await run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height:format=duration', '-of', 'json', file]);
  let j = {};
  try {
    j = JSON.parse(r.stdout || '{}');
  } catch {
    // leave empty: callers fall back
  }
  return { w: j.streams?.[0]?.width || 720, h: j.streams?.[0]?.height || 1280, dur: Number(j.format?.duration) || 0 };
}

const even = (x) => Math.max(2, Math.round(x / 2) * 2);

/** Where the label goes and how big, in video pixels. Size is the label height as % of the video width. */
export function labelBox(b, label, video) {
  const m = Math.round(video.w * 0.045);
  let h = even((video.w * b.size) / 100);
  let w = even((label.w * h) / label.h);
  if (w > video.w - 2 * m) {
    w = even(video.w - 2 * m);
    h = even((label.h * w) / label.w);
  }
  if (b.position === 'custom') {
    const clamp = (v, max) => Math.round(Math.min(Math.max(0, v), Math.max(0, max)));
    return { x: clamp((video.w * b.x) / 100, video.w - w), y: clamp((video.h * b.y) / 100, video.h - h), w, h };
  }
  const [v, hz] = b.position.split('-');
  const x = hz === 'left' ? m : hz === 'right' ? video.w - w - m : Math.round((video.w - w) / 2);
  const y = v === 'top' ? Math.round(m * 1.6) : video.h - h - Math.round(m * 1.6);
  return { x, y, w, h };
}

/** Finished episodes of a language that are on disk, in order. */
function finishedEpisodes(d, lang) {
  const st = loadStudio(d);
  const out = [];
  for (let n = 1; n <= st.options.episode_count; n++) {
    const m = langMedia(st.options, lang, epName(n));
    const f = path.join(files(d).episode(n), m.final);
    if (fs.existsSync(f)) out.push({ n, final: f });
  }
  return out;
}

const labelledFile = (d, n, lang) => path.join(exportsDir(d), `${epName(n)}_${lang}_label.mp4`);
const joinsFile = (d) => path.join(exportsDir(d), 'joins.json');
// What a labelled copy was made from: the label picture, its placement, and the episode file.
// A copy is "old" only when one of these really changed (saving the same label again does not count).
const labelsFile = (d) => path.join(exportsDir(d), 'labels.json');
const LABEL_FORMAT = 2; // 2: keeps the original frames (version 1 added 2 frames at the start)
function labelRecipe(d, b, n, final) {
  const png = labelPng(d, n, b.perEpisode);
  if (!fs.existsSync(png)) return null;
  const pic = crypto.createHash('sha1').update(fs.readFileSync(png)).digest('hex').slice(0, 16);
  const place = b.position === 'custom' ? `custom:${b.x}:${b.y}` : b.position;
  return `${LABEL_FORMAT}|${pic}|${place}|${b.size}|${b.opacity}|${Math.round(mtime(final))}`;
}
const labelFresh = (d, b, n, lang, final) => {
  const out = labelledFile(d, n, lang);
  if (!fs.existsSync(out)) return false;
  const rec = readJson(labelsFile(d), {})[path.basename(out)];
  return !!rec && rec.recipe === labelRecipe(d, b, n, final) && rec.v === Math.round(mtime(out));
};
function rememberLabel(d, b, n, lang, final) {
  const out = labelledFile(d, n, lang);
  const all = readJson(labelsFile(d), {});
  all[path.basename(out)] = { recipe: labelRecipe(d, b, n, final), v: Math.round(mtime(out)) };
  writeJson(labelsFile(d), all);
}

/** Name of a joined video: full series, a range (EP01-EP03), a short list (EP01+EP04), or first-last with a count. */
function joinName(d, lang, ns, versions, total) {
  const all = ns.length === total && ns.every((n, i) => n === i + 1);
  const range = ns.every((n, i) => i === 0 || n === ns[i - 1] + 1);
  const part = all ? 'full' : ns.length === 1 ? epName(ns[0]) : range ? `${epName(ns[0])}-${epName(ns.at(-1))}`
    : ns.length <= 4 ? ns.map(epName).join('+') : `${epName(ns[0])}-${epName(ns.at(-1))}_${ns.length}eps`;
  const kind = versions.every((v) => v === 'label') ? '_label' : versions.some((v) => v === 'label') ? '_mixed' : '';
  return `${path.basename(d)}_${part}_${lang}${kind}.mp4`;
}

function readJoins(d) {
  let j = readJson(joinsFile(d), null);
  if (!j) {
    // Joins made by the first version of this feature (full.json): keep showing them.
    const old = readJson(path.join(exportsDir(d), 'full.json'), {});
    j = {};
    for (const [lang, m] of Object.entries(old)) {
      j[`${path.basename(d)}_full_${lang}${m.labelled ? '_label' : ''}.mp4`] = { lang, episodes: Array.from({ length: m.count }, (_, i) => i + 1), labelled: !!m.labelled, sources: m.sources };
    }
  }
  // Older entries have one "labelled" flag; newer ones say per episode which version was used.
  for (const m of Object.values(j)) if (!m.versions) m.versions = m.episodes.map(() => (m.labelled ? 'label' : 'orig'));
  return j;
}

/** Finished episodes, labelled copies and joined videos, for the dashboard. */
export function exportState(d) {
  const st = loadStudio(d);
  const b = getBranding(d);
  const rel = (p) => path.relative(d, p).split(path.sep).join('/');
  const info = (f) => (fs.existsSync(f) ? { file: rel(f), v: Math.round(mtime(f)), mb: +(fs.statSync(f).size / 1048576).toFixed(1) } : null);
  const joins = readJoins(d);
  const langs = st.options.languages.map((lang) => {
    const fin = finishedEpisodes(d, lang);
    const episodes = fin.map(({ n, final }) => ({
      n, name: epName(n), final: info(final), labelled: info(labelledFile(d, n, lang)), fresh: labelFresh(d, b, n, lang, final),
    }));
    const joined = Object.entries(joins)
      .filter(([f, m]) => m.lang === lang && fs.existsSync(path.join(exportsDir(d), f)))
      .map(([f, m]) => {
        // Up to date when every source video is still the very file that was joined.
        const src = m.episodes.map((n, i) => {
          const e = fin.find((x) => x.n === n);
          return e ? Math.round(mtime(m.versions[i] === 'label' ? labelledFile(d, n, lang) : e.final)) : -1;
        });
        const fresh = JSON.stringify(src) === JSON.stringify(m.sources);
        const kind = m.versions.every((v) => v === 'label') ? 'label' : m.versions.some((v) => v === 'label') ? 'mixed' : 'orig';
        return { ...info(path.join(exportsDir(d), f)), name: f, episodes: m.episodes, versions: m.versions, kind, fresh };
      })
      .sort((a, z) => z.episodes.length - a.episodes.length || a.name.localeCompare(z.name));
    return { lang, total: st.options.episode_count, episodes, joined };
  });
  return { folder: rel(exportsDir(d)), langs };
}

/** Shift an .srt by `offset` seconds and renumber from `start`. */
export function shiftSrt(text, offset, start) {
  const t = (s) => {
    const [h, m, rest] = s.split(':');
    return Number(h) * 3600 + Number(m) * 60 + Number(rest.replace(',', '.'));
  };
  const f = (x) => {
    const ms = Math.round(x * 1000);
    const p = (v, n = 2) => String(v).padStart(n, '0');
    return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
  };
  const blocks = text.replace(/\r/g, '').split(/\n\n+/).map((x) => x.trim()).filter(Boolean);
  let i = start;
  const out = [];
  for (const blk of blocks) {
    const lines = blk.split('\n');
    const k = lines.findIndex((l) => l.includes('-->'));
    if (k < 0) continue;
    const [a, z] = lines[k].split('-->').map((s) => s.trim());
    out.push(`${i++}\n${f(t(a) + offset)} --> ${f(t(z) + offset)}\n${lines.slice(k + 1).join('\n')}`);
  }
  return { text: out.join('\n\n'), next: i };
}

const lastErr = (r) => r.stderr.trim().split('\n').slice(-2).join(' ');

/** Put the label on one finished episode. Reuses an up-to-date copy. Returns the labelled file, or null. */
async function labelOne(d, b, n, lang, final, job) {
  const out = labelledFile(d, n, lang);
  const key = `label:${epName(n)}:${lang}`;
  const png = labelPng(d, n, b.perEpisode);
  if (!b.hasLabel || !fs.existsSync(png)) {
    job.log(`  ${epName(n)} ${lang}: no label saved yet; add a logo or a name in "Label" and save`);
    job.step(key, 'failed', 'no label saved');
    return null;
  }
  if (labelFresh(d, b, n, lang, final)) {
    job.log(`  ${epName(n)} ${lang}: label already up to date`);
    return out;
  }
  job.step(key, 'making');
  fs.mkdirSync(exportsDir(d), { recursive: true });
  const box = labelBox(b, pngSize(png), await probe(final));
  const tmp = out.replace(/\.mp4$/, '.part.mp4');
  const r = await run('ffmpeg', ['-y', '-v', 'error', '-i', final, '-i', png, '-filter_complex',
    `[1:v]scale=${box.w}:${box.h}:flags=lanczos,format=rgba,colorchannelmixer=aa=${b.opacity}[lg];[0:v][lg]overlay=${box.x}:${box.y}:format=auto,format=yuv420p[v]`,
    '-map', '[v]', '-map', '0:a?', '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-fps_mode', 'passthrough', '-c:a', 'copy', '-movflags', '+faststart', tmp],
  { signal: job.signal });
  if (r.code !== 0) {
    fs.rmSync(tmp, { force: true });
    if (job.signal.aborted) throw new Error('Stopped.');
    job.log(`  ${epName(n)} ${lang}: label failed: ${lastErr(r)}`);
    job.step(key, 'failed', 'ffmpeg failed, see the log');
    return null;
  }
  fs.renameSync(tmp, out);
  rememberLabel(d, b, n, lang, final);
  const srt = final.replace(/\.mp4$/, '.srt');
  if (fs.existsSync(srt)) fs.copyFileSync(srt, out.replace(/\.mp4$/, '.srt'));
  job.step(key, 'done');
  job.log(`  ${epName(n)} ${lang}: labelled → exports/${path.basename(out)}`);
  return out;
}

/**
 * Join chosen videos of one language into one video, in episode order. picks: [{ n, v: 'orig' | 'label' }].
 * 'label' uses the labelled copy as it is, or makes it first if there is none. Returns false on failure.
 */
async function joinOne(d, b, lang, picks, job) {
  const st = loadStudio(d);
  const fin = finishedEpisodes(d, lang);
  const ok = picks.filter((p) => fin.some((x) => x.n === p.n)).sort((a, z) => a.n - z.n);
  const skipped = picks.filter((p) => !fin.some((x) => x.n === p.n));
  if (skipped.length) job.log(`  ${lang}: ${skipped.map((p) => epName(p.n)).join(', ')} not finished in this language, left out`);
  if (!ok.length) {
    job.log(`  ${lang}: nothing to join`);
    return true;
  }
  const parts = [];
  for (const { n, v } of ok) {
    if (job.signal.aborted) throw new Error('Stopped.');
    const final = fin.find((x) => x.n === n).final;
    if (v !== 'label') parts.push(final);
    else if (fs.existsSync(labelledFile(d, n, lang))) parts.push(labelledFile(d, n, lang));
    else {
      const out = await labelOne(d, b, n, lang, final, job);
      if (!out) {
        job.log(`  ${lang}: not joined, because ${epName(n)} could not be labelled`);
        return false;
      }
      parts.push(out);
    }
  }
  const names = ok.map((p) => p.n);
  const versions = ok.map((p) => (p.v === 'label' ? 'label' : 'orig'));
  const file = joinName(d, lang, names, versions, st.options.episode_count);
  const out = path.join(exportsDir(d), file);
  const key = `join:${file}`;
  job.step(key, 'making');
  fs.mkdirSync(exportsDir(d), { recursive: true });
  const tmp = out.replace(/\.mp4$/, '.part.mp4');
  const list = path.join(exportsDir(d), `list_${lang}.txt`);
  // Every part has the same size, frame rate and codecs, so streams are copied (fast, no quality loss).
  fs.writeFileSync(list, parts.map((p) => `file '${p.replace(/'/g, "'\\''")}'\n`).join(''));
  const r = await run('ffmpeg', ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', '-movflags', '+faststart', tmp], { signal: job.signal });
  fs.rmSync(list, { force: true });
  if (r.code !== 0) {
    fs.rmSync(tmp, { force: true });
    if (job.signal.aborted) throw new Error('Stopped.');
    job.log(`  ${lang}: joining failed: ${lastErr(r)}`);
    job.step(key, 'failed', 'ffmpeg failed, see the log');
    return false;
  }
  fs.renameSync(tmp, out);
  // Joined subtitles: each episode's lines shifted by the length of the episodes before it.
  let offset = 0;
  let next = 1;
  const srts = [];
  for (const p of parts) {
    const srt = p.replace(/\.mp4$/, '.srt');
    if (fs.existsSync(srt)) {
      const s = shiftSrt(fs.readFileSync(srt, 'utf8'), offset, next);
      if (s.text) srts.push(s.text);
      next = s.next;
    }
    offset += (await probe(p)).dur;
  }
  fs.writeFileSync(out.replace(/\.mp4$/, '.srt'), srts.join('\n\n') + '\n');
  const joins = readJoins(d);
  joins[file] = { lang, episodes: names, versions, sources: parts.map((p) => Math.round(mtime(p))) };
  writeJson(joinsFile(d), joins);
  job.step(key, 'done');
  const desc = ok.map((p) => `${epName(p.n)}${p.v === 'label' ? ' (label)' : ''}`).join(', ');
  job.log(`  ${lang}: joined ${desc}, ${Math.round(offset)}s → exports/${file}`);
  return true;
}

/**
 * Clean a request from the dashboard.
 * label: { action: 'label', items: [{ n, lang }] } makes a labelled copy of each original.
 * join:  { action: 'join', items: [{ n, lang, v: 'orig' | 'label' }] } joins per language, one version per episode.
 */
export function cleanExportRequest(d, body = {}) {
  const st = loadStudio(d);
  const action = body.action;
  if (!['label', 'join'].includes(action)) return { error: 'Unknown action.' };
  const items = (Array.isArray(body.items) ? body.items : [])
    .map((x) => ({ n: Number(x?.n), lang: String(x?.lang || ''), v: x?.v === 'label' ? 'label' : 'orig' }))
    .filter((x) => Number.isInteger(x.n) && x.n >= 1 && x.n <= st.options.episode_count && st.options.languages.includes(x.lang));
  if (!items.length) return { error: 'Tick at least one video.' };
  const byLang = {};
  for (const x of items) (byLang[x.lang] ||= []).push(x);
  if (action === 'join') {
    for (const [lang, xs] of Object.entries(byLang)) {
      const dup = xs.find((x, i) => xs.findIndex((y) => y.n === x.n) !== i);
      if (dup) return { error: `${epName(dup.n)} ${lang}: tick the original or the labelled one, not both.` };
    }
    if (!Object.values(byLang).some((xs) => xs.length >= 2)) return { error: 'Tick at least two videos of the same language to join.' };
  }
  const needsLabel = action === 'label' || items.some((x) => x.v === 'label' && !fs.existsSync(labelledFile(d, x.n, x.lang)));
  if (needsLabel && !getBranding(d).hasLabel) return { error: 'Save a label first: add a logo or a name in "Label".' };
  return { action, byLang, count: items.length };
}

/** Run a label or join request. */
export async function runExport(d, req, job) {
  const b = getBranding(d);
  const failed = [];
  for (const [lang, xs] of Object.entries(req.byLang)) {
    if (req.action === 'label') {
      const fin = finishedEpisodes(d, lang);
      for (const { n } of [...new Map(xs.map((x) => [x.n, x])).values()].sort((a, z) => a.n - z.n)) {
        if (job.signal.aborted) throw new Error('Stopped.');
        const e = fin.find((x) => x.n === n);
        if (!e) {
          job.log(`  ${epName(n)} ${lang}: not finished yet, skipped`);
          continue;
        }
        if (!(await labelOne(d, b, n, lang, e.final, job))) failed.push(`${epName(n)} ${lang}`);
      }
    } else if (xs.length < 2) job.log(`  ${lang}: only one video ticked, nothing to join`);
    else if (!(await joinOne(d, b, lang, xs, job))) failed.push(`join ${lang}`);
  }
  if (failed.length) throw new Error(`Failed: ${failed.join(', ')}. Finished files are kept.`);
}

/**
 * After a Generate run: if "label automatically" is on, label every finished episode and join the full series
 * with the label; otherwise join the full series of originals. Free, local.
 */
export async function makeExports(d, job) {
  const b = getBranding(d);
  const auto = b.enabled && b.hasLabel;
  const failed = [];
  for (const lang of loadStudio(d).options.languages) {
    const fin = finishedEpisodes(d, lang);
    if (!fin.length) continue;
    if (auto) {
      for (const { n, final } of fin) if (!(await labelOne(d, b, n, lang, final, job))) failed.push(`${epName(n)} ${lang}`);
      if (failed.length) continue;
    }
    if (fin.length < 2) continue;
    if (!(await joinOne(d, b, lang, fin.map(({ n }) => ({ n, v: auto ? 'label' : 'orig' })), job))) failed.push(lang);
  }
  if (failed.length) throw new Error(`Export failed for: ${failed.join(', ')}. Finished files are kept.`);
}

/**
 * Which video a delete request points at: a labelled copy or joined video in exports/, or a finished episode.
 * Returns { file, kind } or { error }. Only these files can be deleted this way.
 */
export function deletableVideo(d, rel) {
  const full = path.resolve(d, String(rel || ''));
  if (!full.startsWith(d + path.sep) || !full.endsWith('.mp4') || !fs.existsSync(full)) return { error: 'No such video.' };
  if (path.dirname(full) === exportsDir(d)) return { file: full, kind: readJoins(d)[path.basename(full)] ? 'joined' : 'labelled' };
  const st = loadStudio(d);
  for (let n = 1; n <= st.options.episode_count; n++) {
    for (const lang of st.options.languages) {
      if (full === path.join(files(d).episode(n), langMedia(st.options, lang, epName(n)).final)) return { file: full, kind: 'episode' };
    }
  }
  return { error: 'Only finished episodes, labelled copies and joined videos can be deleted here.' };
}

/** Forget a joined video after it is deleted. */
export function forgetJoin(d, file) {
  const j = readJoins(d);
  if (j[path.basename(file)]) {
    delete j[path.basename(file)];
    writeJson(joinsFile(d), j);
  }
}

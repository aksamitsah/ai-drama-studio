// Paid generation: work out exactly which files are missing and what they cost, then make them by
// running the project's drama.py with --yes, one shot per process so shots run in parallel.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { files, langModes, dubSource, langMedia, loadConfig, loadStudio, readEpisode, syncEngine, addSpend } from './projects.js';
import { PYTHON, epName, pool, readJson, run, writeJson } from './util.js';
import { softenShot } from './writer.js';
import { makeExports } from './export.js';
import { getSettings } from './system.js';

// ---------------------------------------------------------------- shots Google's video model refused
// We remember exactly what was refused (a fingerprint of the frame + prompt + lines), so the same
// content is never sent again unchanged: it is reworded first.
const blockedFile = (d) => path.join(d, 'blocked.json');
const readBlocked = (d) => readJson(blockedFile(d), {});
function shotPrint(d, n, s) {
  const img = path.join(files(d).episode(n), 'images', `${s.id}.png`);
  const st = has(img) ? fs.statSync(img) : null;
  const key = JSON.stringify([s.video_prompt, s.dialogue, st ? [st.size, Math.round(st.mtimeMs)] : null]);
  return crypto.createHash('sha1').update(key).digest('hex').slice(0, 16);
}
export function rememberBlocked(d, n, s, code) {
  const all = readBlocked(d);
  all[`${epName(n)}:${s.id}`] = { print: shotPrint(d, n, s), code: code || null, at: new Date().toISOString() };
  writeJson(blockedFile(d), all);
}
function forgetBlocked(d, n, shotId) {
  const all = readBlocked(d);
  if (!all[`${epName(n)}:${shotId}`]) return;
  delete all[`${epName(n)}:${shotId}`];
  writeJson(blockedFile(d), all);
}
function knownBlocked(d, n, s) {
  const b = readBlocked(d)[`${epName(n)}:${s.id}`];
  return Boolean(b && b.print === shotPrint(d, n, s));
}

// Words that, together, often get a shot refused: a weapon near a person, someone restrained or hurt.
const RISK_WEAPON = /\b(knife|knives|blade|sickle|machete|axe|sword|dagger|gun|rifle|pistol|spear|khukuri|kukri)\b/i;
const RISK_HARM = /\b(tied|bound|captive|hostage|gag\w*|cage[sd]?|chok\w*|stab\w*|shoot\w*|shot (?:him|her)|blood\w*|wound\w*|kill\w*|dead|corpse|strangl\w*|beat(?:s|en|ing)? (?:him|her)|cut\w* (?:his|her|the rope))\b/i;
export function riskyShot(s) {
  const t = `${s.image_prompt} ${s.video_prompt} ${(s.dialogue || []).map((l) => Object.values(l.text || {}).join(' ')).join(' ')}`;
  return RISK_WEAPON.test(t) && RISK_HARM.test(t);
}
const supportCode = (t) => (t.match(/Support codes?:\s*([\d, ]+)/i) || [])[1]?.trim();

function clipSeconds(cfg, requested) {
  const allowed = cfg.vertex_video_durations || [4, 6, 8];
  return allowed.reduce((best, a) => {
    const da = Math.abs(a - requested);
    const db = Math.abs(best - requested);
    return da < db || (da === db && a > best) ? a : best;
  }, allowed[0]);
}

const has = (p) => fs.existsSync(p);

/** Characters described as under 18 (Google's Veo refuses to animate start frames showing children). */
export function childCharacters(chars) {
  const age = /\b(?:[1-9]|1[0-7])[- ](?:year|yr)s?[- ]old\b/i;
  const young = /\b(?:child|kid|toddler|infant|schoolboy|schoolgirl|little (?:boy|girl))\b/i;
  const animal = /\b(?:rhino\w*|elephant|calf|dog|puppy|cat|kitten|tiger|horse|bird|monkey|animal|creature)\b/i;
  return chars.filter((c) => {
    const t = `${c.look || ''} ${c.name || ''}`;
    return age.test(t) || (young.test(t) && !animal.test(t));
  });
}

/**
 * The list of paid work still to do for these episodes, each with its price.
 * Items: { kind, ep, shot, lang, usd, label, args } where args are drama.py arguments.
 */
export function plan(d, episodes) {
  const st = loadStudio(d);
  const o = st.options;
  const cfg = loadConfig(d);
  const f = files(d);
  const items = [];
  const blocked = [];
  const imgPrice = cfg.price_per_image_usd;
  const modes = langModes(o);
  const speakLangs = o.languages.filter((l) => modes[l] === 'speak');
  const voiceLangs = o.languages.filter((l) => modes[l] !== 'speak'); // dub + voiceover need AI voices
  const needsBase = o.languages.some((l) => modes[l] === 'voiceover'); // one shared silent set of clips
  const prices = cfg.vertex_price_per_video_second_usd;
  const speakRate = prices.with_audio;
  const baseRate = prices[cfg.vertex_video_audio ? 'with_audio' : 'silent'];

  const chars = readJson(f.characters, { characters: [] }).characters;
  const kids = new Set(childCharacters(chars).map((c) => c.id));
  const missingRefs = chars.filter((c) => !has(path.join(f.refs, `${c.id}.png`)));
  if (missingRefs.length) {
    items.push({
      kind: 'refs',
      usd: imgPrice * missingRefs.length,
      label: `Character sheets: ${missingRefs.map((c) => c.name).join(', ')}`,
      count: missingRefs.length,
      keys: missingRefs.map((c) => `ref:${c.id}`),
      args: ['characters', '--yes'],
    });
  }

  for (const n of episodes) {
    const ep = readEpisode(d, n);
    const name = epName(n);
    if (!ep?.shots?.length) {
      blocked.push(`${name} is not written yet.`);
      continue;
    }
    const dir = f.episode(n);
    for (const s of ep.shots) {
      if (!has(path.join(dir, 'images', `${s.id}.png`))) {
        items.push({ kind: 'image', ep: n, shot: s.id, keys: [`image:${name}:${s.id}`], usd: imgPrice, label: `${name} ${s.id} start frame`, args: ['images', name, '--only', s.id, '--yes'] });
      }
    }
    // Video: one set per speaking language, plus one shared silent set if any language is voice-over.
    const sets = [...speakLangs.map((l) => ({ lang: l, dir: `clips_speak_${l}`, rate: speakRate })), ...(needsBase ? [{ lang: null, dir: 'clips', rate: baseRate }] : [])];
    for (const set of sets) {
      for (const s of ep.shots) {
        if (has(path.join(dir, set.dir, `${s.id}.mp4`))) continue;
        const secs = clipSeconds(cfg, s.duration);
        const args = set.lang ? ['video', name, '--speak', set.lang, '--only', s.id, '--yes'] : ['video', name, '--only', s.id, '--yes'];
        const what = set.lang ? `speaking ${set.lang}` : 'silent, for voice-over';
        const child = (s.characters || []).some((c) => kids.has(c));
        const risky = riskyShot(s);
        const refused = knownBlocked(d, n, s);
        items.push({ kind: 'video', ep: n, shot: s.id, lang: set.lang, child, risky, refused, keys: [`video:${name}:${s.id}:${set.dir}`], usd: set.rate * secs, label: `${name} ${s.id} video ${secs}s (${what})`, args });
      }
    }
    // AI voices for dubbed and voice-over languages.
    {
      for (const lang of voiceLangs) {
        for (const s of ep.shots) {
          const lines = s.dialogue || [];
          const missing = lines.filter((_, i) => !has(path.join(dir, 'voice', lang, `${s.id}_${String(i + 1).padStart(2, '0')}.wav`)));
          if (!missing.length) continue;
          const chars = missing.reduce((a, l) => a + String(l.text?.[lang] || '').length, 0);
          items.push({
            kind: 'voice', ep: n, shot: s.id, lang, keys: [`voice:${name}:${s.id}:${lang}`],
            usd: (cfg.price_per_1k_voice_chars_usd * chars) / 1000,
            label: `${name} ${s.id} voice (${lang}, ${missing.length} line${missing.length > 1 ? 's' : ''})`,
            args: ['voice', name, '--lang', lang, '--only', s.id, '--yes'],
          });
        }
      }
    }
  }
  const total = Math.round(items.reduce((a, i) => a + i.usd, 0) * 100) / 100;
  const warnings = [];
  const childClips = items.filter((i) => i.child);
  if (childClips.length) {
    const who = chars.filter((c) => kids.has(c.id)).map((c) => c.name.split(',')[0]).join(', ');
    warnings.push(`${childClips.length} of ${items.filter((i) => i.kind === 'video').length} video clips show a child (${who}). Google's Veo refuses to animate a start frame with a child in it, so these clips will almost certainly fail. Google does not charge for blocked clips, but the start frames are still paid. To film them, make these characters adults (Characters tab), or keep the children out of frame.`);
  }
  const refusedClips = items.filter((i) => i.refused && !i.child);
  if (refusedClips.length) {
    warnings.push(`Google refused ${[...new Set(refusedClips.map((i) => `${epName(i.ep)} ${i.shot}`))].join(', ')} before. Claude will reword ${refusedClips.length > 1 ? 'those shots' : 'that shot'} first so the same thing is not sent again. Refused clips are not charged.`);
  }
  const riskyClips = items.filter((i) => i.risky && !i.refused && !i.child);
  if (riskyClips.length) {
    warnings.push(`${[...new Set(riskyClips.map((i) => `${epName(i.ep)} ${i.shot}`))].join(', ')} ${riskyClips.length > 1 ? 'show' : 'shows'} a weapon together with someone restrained or hurt; Google may refuse ${riskyClips.length > 1 ? 'them' : 'it'}. If it does, Claude rewords the shot and tries once more automatically (refusals are not charged).`);
  }
  return { items, total, blocked, warnings };
}

export function summarize(items) {
  const by = {};
  for (const i of items) {
    const k = i.kind;
    by[k] = by[k] || { kind: k, count: 0, usd: 0 };
    by[k].count += i.count || 1;
    by[k].usd += i.usd;
  }
  return Object.values(by).map((x) => ({ ...x, usd: Math.round(x.usd * 100) / 100 }));
}

/** drama.py arguments that make one language's finished episode, by that language's mode. */
export function assembleArgs(o, n, lang) {
  const m = langMedia(o, lang, epName(n));
  if (m.mode === 'speak') return ['assemble', epName(n), '--speak', lang];
  if (m.mode === 'dub') return ['assemble', epName(n), '--lang', lang, '--dub-from', m.from];
  return ['assemble', epName(n), '--lang', lang];
}

/** Run drama.py in the project folder. Returns true on success. */
export async function engine(d, args, { log, signal }) {
  syncEngine(d);
  const r = await run(PYTHON, ['drama.py', ...args], { cwd: d, signal, onLine: (l) => log(l) });
  return r.code === 0;
}

/**
 * Make everything in the plan, then assemble finished episodes. `job` gives log/progress/signal.
 * Order: character sheets, then all start frames, then video (and voices), then assembly.
 */
/** Sort an engine error into a reason the user can act on. */
export function reasonOf(lines) {
  const t = lines.join('\n');
  if (/person\/face generation|17301594/.test(t)) return 'child';
  if (/usage guidelines|58061214|filtered out|filtered count|could not generate|Support codes?:|raiMediaFiltered|responsible AI/i.test(t)) return 'filtered';
  if (/HTTP 429|RESOURCE_EXHAUSTED/.test(t)) return 'busy';
  if (/network error|timed out|HTTP 50[03]/.test(t)) return 'network';
  if (/not signed in|HTTP 40[13]/.test(t)) return 'auth';
  return 'other';
}

const REASON_SHORT = {
  child: 'blocked: a child is in the frame',
  filtered: "blocked by Google's content rules",
  busy: 'Google was busy, retry',
  network: 'network error, retry',
  auth: 'Google sign-in problem',
  other: 'failed, see the log',
};

const REASONS = {
  child: (n) => `${n} clip(s) blocked by Google: the start frame shows a child. Veo will not animate children, so Retry will fail again. Make those characters adults (Characters tab, then redo the start frames), or keep children out of those shots.`,
  filtered: (n) => `${n} clip(s) refused by Google's content rules even after Claude reworded them (not charged). The start frame itself is probably the trigger (a weapon near a person, someone tied up or hurt): open the episode, ask Claude to change that shot's picture, then press Retry.`,
  busy: (n) => `${n} step(s) failed because Google was busy (rate limit). Wait a few minutes and press Retry.`,
  network: (n) => `${n} step(s) failed on a network error or timeout. Press Retry.`,
  auth: (n) => `${n} step(s) failed: Google sign-in problem. Check Settings.`,
  other: (n) => `${n} step(s) failed for another reason: see the log.`,
  skipped: (n) => `${n} step(s) skipped because an earlier step for the same shot failed.`,
};

export async function runGeneration(d, episodes, job, maxParallel) {
  const { items } = plan(d, episodes);
  const o = loadStudio(d).options;
  const total = items.length + episodes.length * o.languages.length;
  let done = 0;
  const failed = [];
  const counts = {};
  const badFrames = new Set(); // `${ep}:${shot}` whose start frame failed in this run
  const badClips = new Set(); // `${ep}:${shot}:${lang|''}` whose clip failed
  job.progress(0, total);

  const step = async (it) => {
    if (job.signal.aborted) return;
    if (it.kind === 'video' && badFrames.has(`${it.ep}:${it.shot}`)) {
      job.log(`▶ ${it.label}: skipped, its start frame failed`);
      for (const k of it.keys || []) job.step(k, 'skipped', 'its start frame failed');
      counts.skipped = (counts.skipped || 0) + 1;
      badClips.add(`${it.ep}:${it.shot}:${it.lang || ''}`);
      failed.push(it.label);
      job.progress(++done, total);
      return;
    }
    job.log(`▶ ${it.label}`);
    for (const k of it.keys || []) job.step(k, 'making');
    const tag = it.shot || it.kind;
    const once = async () => {
      const errs = [];
      const ok = await engine(d, it.args, {
        log: (l) => {
          if (/ERROR|error/.test(l)) errs.push(l);
          job.log(`  ${tag}: ${l}`);
        },
        signal: job.signal,
      });
      return { ok, errs };
    };
    const shotNow = () => readEpisode(d, it.ep)?.shots?.find((s) => s.id === it.shot);
    // Reword with Claude: never send Google content it already refused.
    const reword = async (attempt, refusal) => {
      job.log(`  ${tag}: Google refused this shot; asking Claude to reword it (attempt ${attempt})...`);
      try {
        const r = await softenShot(d, it.ep, it.shot, { refusal, attempt, model: getSettings().claude_model, signal: job.signal, onUsage: job.claudeUsage });
        job.log(`  ${tag}: reworded: ${r.changed}`);
        if (r.dialogueChanged) {
          // Lines changed: old AI voices for this shot no longer match, so they are remade (voices run after video).
          for (const lang of fs.existsSync(path.join(files(d).episode(it.ep), 'voice')) ? fs.readdirSync(path.join(files(d).episode(it.ep), 'voice')) : []) {
            const dir = path.join(files(d).episode(it.ep), 'voice', lang);
            for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) if (f.startsWith(`${it.shot}_`)) fs.rmSync(path.join(dir, f));
          }
          job.log(`  ${tag}: the lines changed too; this shot's AI voices will be remade.`);
        }
        return true;
      } catch (e) {
        job.log(`  ${tag}: could not reword (${e.message}).`);
        return false;
      }
    };
    // At most 2 rewordings per clip per run, so a stubborn shot never loops (refused clips are free).
    let rewordings = 0;
    if (it.kind === 'video' && !it.child && shotNow() && knownBlocked(d, it.ep, shotNow())) {
      job.log(`  ${tag}: Google refused this exact shot before; rewording first instead of sending it again.`);
      if (!(await reword(++rewordings, 'refused in an earlier run'))) rewordings = 2;
    }
    let { ok, errs } = await once();
    while (!ok && it.kind === 'video' && !it.child && !job.signal.aborted && rewordings < 2 && reasonOf(errs) === 'filtered') {
      const s = shotNow();
      if (s) rememberBlocked(d, it.ep, s, supportCode(errs.join(' ')));
      if (!(await reword(++rewordings, errs.join(' ').slice(0, 400)))) break;
      job.log(`  ${tag}: trying again with the reworded shot (not charged if refused).`);
      ({ ok, errs } = await once());
    }
    if (ok && it.kind === 'video') forgetBlocked(d, it.ep, it.shot);
    if (!ok && it.kind === 'video' && reasonOf(errs) === 'filtered' && shotNow()) rememberBlocked(d, it.ep, shotNow(), supportCode(errs.join(' ')));
    const r = ok ? null : reasonOf(errs);
    for (const k of it.keys || []) job.step(k, ok ? 'done' : job.signal.aborted ? 'stopped' : 'failed', r ? REASON_SHORT[r] : undefined);
    if (ok) {
      addSpend(d, it.usd);
      job.googleSpend(it.usd);
    } else if (!job.signal.aborted) {
      failed.push(it.label);
      counts[r] = (counts[r] || 0) + 1;
      if (it.kind === 'image') badFrames.add(`${it.ep}:${it.shot}`);
      if (it.kind === 'video') badClips.add(`${it.ep}:${it.shot}:${it.lang || ''}`);
    }
    job.progress(++done, total);
  };

  for (const kind of ['refs', 'image', 'video', 'voice']) {
    // Voices are planned again after video: a reworded shot may have new lines to voice.
    const batch = kind === 'voice' ? plan(d, episodes).items.filter((i) => i.kind === 'voice') : items.filter((i) => i.kind === kind);
    if (!batch.length) continue;
    job.log(`— ${kind === 'refs' ? 'character sheets' : kind} (${batch.length}) —`);
    // The image model has a low per-minute quota: two at a time avoids most "Google is busy" errors.
    const limit = kind === 'refs' ? 1 : kind === 'image' ? Math.min(2, maxParallel) : maxParallel;
    await pool(batch, limit, step);
    if (job.signal.aborted) throw new Error('Stopped.');
  }

  job.log('— assembling episodes (free) —');
  const notAssembled = [];
  for (const n of episodes) {
    const ep = readEpisode(d, n);
    for (const lang of o.languages) {
      if (job.signal.aborted) throw new Error('Stopped.');
      const m = langMedia(o, lang, epName(n));
      const missing = (ep?.shots || []).filter((s) => !has(path.join(files(d).episode(n), m.clips, `${s.id}.mp4`))).map((s) => s.id);
      if (missing.length) {
        job.log(`  ${epName(n)} ${lang}: not assembled yet, ${missing.length} clip(s) missing (${missing.join(', ')})`);
        job.step(`final:${epName(n)}:${lang}`, 'skipped', `${missing.length} clip(s) missing`);
        notAssembled.push(`${epName(n)} ${lang}`);
        job.progress(++done, total);
        continue;
      }
      const args = assembleArgs(o, n, lang);
      job.step(`final:${epName(n)}:${lang}`, 'making');
      const ok = await engine(d, args, { log: (l) => job.log(`  ${epName(n)} ${lang}: ${l}`), signal: job.signal });
      job.step(`final:${epName(n)}:${lang}`, ok ? 'done' : 'failed', ok ? undefined : 'assembly failed, see the log');
      if (!ok) {
        failed.push(`${epName(n)} assemble (${lang})`);
        counts.other = (counts.other || 0) + 1;
      }
      job.progress(++done, total);
    }
  }
  // Free finishing: label each finished episode and join the full series (see export.js).
  job.log('— export: label and full series (free) —');
  try {
    await makeExports(d, job);
  } catch (e) {
    if (job.signal.aborted) throw e;
    failed.push('export');
    counts.other = (counts.other || 0) + 1;
    job.log(`  ${e.message}`);
  }
  if (failed.length) {
    const order = ['child', 'filtered', 'busy', 'network', 'auth', 'other', 'skipped'];
    const lines = order.filter((k) => counts[k]).map((k) => REASONS[k](counts[k]));
    if (notAssembled.length) lines.push(`Not assembled yet (clips missing): ${notAssembled.join(', ')}.`);
    lines.push('Finished files are kept and not paid for again.');
    job.log('— summary —');
    for (const l of lines) job.log(`  ${l}`);
    throw new Error(lines.join(' '));
  }
}

/**
 * Everything the project folder should hold, file by file, with a status:
 * done (on disk), making / failed / skipped / stopped (from the latest run), or pending.
 */
export function fileTree(d, latestJob) {
  const st = loadStudio(d);
  const o = st.options;
  const f = files(d);
  const steps = latestJob?.steps || {};
  const running = latestJob?.status === 'running';
  const rel = (p) => path.relative(d, p).split(path.sep).join('/');
  const status = (key, file) => {
    if (has(file)) return { status: 'done', file: rel(file), v: Math.round(fs.statSync(file).mtimeMs) };
    const s = steps[key];
    if (!s || (s.status === 'making' && !running)) return { status: 'pending' };
    return { ...s };
  };
  const modes = langModes(o);
  const speakLangs = o.languages.filter((l) => modes[l] === 'speak');
  const voiceLangs = o.languages.filter((l) => modes[l] !== 'speak');
  const sets = [...speakLangs.map((l) => ({ dir: `clips_speak_${l}`, label: `video (${l} speaking)` })),
    ...(o.languages.some((l) => modes[l] === 'voiceover') ? [{ dir: 'clips', label: 'video (shared, for voice-over)' }] : [])];
  const chars = readJson(f.characters, { characters: [] }).characters || [];
  const out = {
    folder: d,
    running,
    sets: sets.map((x) => x.label),
    voiceLangs,
    refs: chars.map((c) => ({ id: c.id, name: c.name, ...status(`ref:${c.id}`, path.join(f.refs, `${c.id}.png`)) })),
    episodes: [],
  };
  for (let n = 1; n <= o.episode_count; n++) {
    const name = epName(n);
    const ep = readEpisode(d, n);
    const dir = f.episode(n);
    const shots = (ep?.shots || []).map((s) => ({
      id: s.id,
      seconds: s.duration,
      characters: s.characters || [],
      frame: status(`image:${name}:${s.id}`, path.join(dir, 'images', `${s.id}.png`)),
      clips: sets.map((set) => status(`video:${name}:${s.id}:${set.dir}`, path.join(dir, set.dir, `${s.id}.mp4`))),
      voices: voiceLangs.map((lang) => {
        const lines = s.dialogue || [];
        if (!lines.length) return { status: 'none' };
        const wavs = lines.map((_, i) => path.join(dir, 'voice', lang, `${s.id}_${String(i + 1).padStart(2, '0')}.wav`));
        if (wavs.every(has)) return { status: 'done', file: rel(wavs[0]), files: wavs.map(rel), count: wavs.length };
        return status(`voice:${name}:${s.id}:${lang}`, wavs.find((w) => !has(w)));
      }),
    }));
    out.episodes.push({
      n, name, title: ep?.title || '', written: shots.length > 0, folder: rel(dir),
      shots,
      finals: o.languages.map((lang) => {
        const m = langMedia(o, lang, name);
        return { lang, mode: m.mode, ...status(`final:${name}:${lang}`, path.join(dir, m.final)) };
      }),
    });
  }
  return out;
}

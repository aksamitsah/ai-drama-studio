// Script review before any money is spent on Google.
// Two layers:
//  1. rule checks: free and instant (length, words per second in every language, character "look" text kept
//     word for word, words Google's video model often refuses, text/logos in frame).
//  2. a Claude review on the user's Claude plan: hook in the first 3 seconds, cliffhanger, continuity with the
//     episodes around it, natural dialogue in each language, filmability. Saved to episodes/EPxx/review.json and
//     marked out of date as soon as the episode's shots change.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { askClaude } from './claude.js';
import { LANGUAGES, files, loadStudio, readEpisode } from './projects.js';
import { FILMABLE_RULES } from './writer.js';
import { epName, readJson, readText, writeJson } from './util.js';

const WORDS_PER_SECOND = 2.5;
const reviewFile = (d, n) => path.join(files(d).episode(n), 'review.json');

/** Fingerprint of what gets filmed: any edit to the shots makes an old review out of date. */
export function shotsHash(ep) {
  const s = JSON.stringify({ title: ep?.title || '', shots: ep?.shots || [] });
  return crypto.createHash('sha1').update(s).digest('hex').slice(0, 16);
}

// Words that often get a shot refused by the video model (no charge, but no clip and a retry).
const RISKY = /\b(knife|knives|blade|sword|dagger|machete|axe|gun|guns|rifle|pistol|revolver|shotgun|bullet|aim(?:s|ed|ing)? at|blood|bloody|bleed(?:s|ing)?|wound(?:ed)?|corpse|dead body|kill(?:s|ed|ing)?|murder(?:s|ed)?|stab(?:s|bed|bing)?|shoot(?:s|ing)?|shot dead|strangl\w*|chok(?:e|es|ed|ing)|tied up|gag(?:ged)?|hostage|caged|chained|punch(?:es|ed|ing)?|slap(?:s|ped|ping)?|beat(?:s|en|ing)? (?:him|her|them))\b/i;
const TEXTY = /\b(sign ?board|signage|logo|brand name|handwritten|caption|subtitle|headline|banner reading|label reading|text reading|the words)\b/i;
const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
const wordCount = (s) => String(s || '').split(/\s+/).filter(Boolean).length;

/**
 * Free checks. Returns [{shot, area, severity, problem, fix, source}] in the same shape as Claude's issues,
 * so the page can list them together.
 */
export function ruleChecks(d, n) {
  const ep = readEpisode(d, n);
  if (!ep?.shots?.length) return [];
  const o = loadStudio(d).options;
  const chars = readJson(files(d).characters, { characters: [] }).characters || [];
  const byId = Object.fromEntries(chars.map((c) => [c.id, c]));
  const out = [];
  const add = (shot, area, severity, problem, fix) => out.push({ shot, area, severity, problem, fix, source: 'rules' });

  const total = ep.shots.reduce((a, s) => a + Number(s.duration || 0), 0);
  if (Math.abs(total - o.episode_seconds) > 6) {
    add('episode', 'pacing', 'medium', `The episode is ${total}s; the target is ${o.episode_seconds}s.`,
      total > o.episode_seconds ? 'Cut or shorten a shot.' : 'Add a shot or lengthen one.');
  }

  for (const s of ep.shots) {
    // Lines must fit in the clip in every language (each version is spoken on its own).
    for (const lang of o.languages) {
      const words = (s.dialogue || []).reduce((a, l) => a + wordCount(l.text?.[lang]), 0);
      const max = Math.floor(s.duration * WORDS_PER_SECOND);
      if (words > max + 1) {
        const name = LANGUAGES[lang] || lang;
        add(s.id, 'dialogue', words > max * 1.4 ? 'high' : 'medium',
          `${name}: ${words} words for a ${s.duration}s shot (about ${max} fit). The voice will rush or get cut off.`,
          `Shorten the ${name} line, or make the shot longer.`);
      }
    }
    // Faces stay the same only if every image prompt repeats the character's look text.
    for (const id of s.characters || []) {
      const c = byId[id];
      if (!c?.look) continue;
      const p = norm(s.image_prompt);
      if (p.includes(norm(c.look))) continue;
      const chunk = norm(c.look).split(',').slice(0, 3).join(',');
      const partly = p.includes(chunk);
      add(s.id, 'continuity', partly ? 'low' : 'medium',
        partly
          ? `${c.name}'s look text is shortened in the image prompt; clothes or props may change between shots.`
          : `${c.name} is in frame but their look text is missing from the image prompt; face and clothes may not match other shots.`,
        `Paste ${c.name}'s full look text into the image prompt.`);
    }
    const lineText = (s.dialogue || []).map((l) => l.text?.[o.languages[0]] || '').join(' ');
    // A character's fixed look (e.g. a slung rifle) is already accepted; check only what this shot adds.
    let scene = String(s.image_prompt);
    for (const c of chars) if (c.look) scene = scene.split(c.look).join(' ');
    const risky = `${scene} ${s.video_prompt}`.match(RISKY) || lineText.match(RISKY);
    if (risky) {
      add(s.id, 'filmable', 'medium', `"${risky[0]}" often gets a shot refused by Google's video model.`,
        'Show the result or a reaction instead, or keep it off-screen.');
    }
    const texty = String(s.image_prompt).match(TEXTY);
    if (texty) add(s.id, 'visual', 'low', `"${texty[0]}": readable text or logos usually come out garbled.`, 'Describe the object without readable text.');
  }
  return out;
}

// ---------------------------------------------------------------- Claude review
const AREAS = ['hook', 'cliffhanger', 'continuity', 'dialogue', 'translation', 'filmable', 'visual', 'pacing'];
const check = { type: 'object', required: ['ok', 'note'], properties: { ok: { type: 'boolean' }, note: { type: 'string' } } };
const schema = {
  type: 'object',
  required: ['score', 'summary', 'hook', 'cliffhanger', 'continuity', 'issues'],
  properties: {
    score: { type: 'integer', minimum: 1, maximum: 10, description: 'How ready this episode is to film; 10 = film it now.' },
    summary: { type: 'string', description: 'Two sentences: the strongest part and the biggest problem.' },
    hook: check,
    cliffhanger: check,
    continuity: check,
    issues: {
      type: 'array',
      maxItems: 10,
      items: {
        type: 'object',
        required: ['shot', 'area', 'severity', 'problem', 'fix'],
        properties: {
          shot: { type: 'string', description: 'Shot id like S03, or "episode".' },
          area: { type: 'string', enum: AREAS },
          severity: { type: 'string', enum: ['high', 'medium', 'low'] },
          problem: { type: 'string' },
          fix: { type: 'string', description: 'A concrete change a writer can make.' },
        },
      },
    },
  },
};

const SYSTEM = `You are the script editor of a vertical (9:16) AI-generated short drama for phones. Before any money is
spent on generating video, you check one episode and report only real problems, most important first.
Judge:
- hook: does something gripping happen or get said within the first 3 seconds (the first shot)?
- cliffhanger: does the last shot leave a question that makes viewers swipe to the next episode?
- continuity: does it follow from the previous episode and lead to the next beat? Same places, props, clothes,
  injuries, time of day; characters know only what they have learned.
- dialogue: natural, and short enough to speak in the shot (about 2.5 words per second).
- translation: every language reads as natural spoken language in its own script, not a word-for-word copy.
- filmable / visual: an image model draws the first frame and a video model moves it; one clear action and one
  camera move per shot; no readable text or logos.
Shots can only be 4, 6 or 8 seconds (the video model accepts nothing else), so never suggest other lengths;
an episode within 4 seconds of its target length is fine.
Do not invent problems. A good episode gets few issues and a high score. Answer only with JSON that matches the schema.`;

export function readReview(d, n) {
  const r = readJson(reviewFile(d, n), null);
  if (!r?.claude) return null;
  return { ...r, fresh: r.hash === shotsHash(readEpisode(d, n)) };
}

/** Small state for lists and the cost screen: none | old | good | fix, plus counts. Includes the free checks. */
export function reviewState(d, n) {
  const ep = readEpisode(d, n);
  if (!ep?.shots?.length) return null;
  const r = readReview(d, n);
  const rules = ruleChecks(d, n);
  const ruleHigh = rules.filter((i) => i.severity === 'high').length;
  if (!r) return { state: 'none', high: ruleHigh, rules: rules.length };
  if (!r.fresh) return { state: 'old', high: ruleHigh, rules: rules.length, score: r.claude.score };
  const c = r.claude;
  const high = ruleHigh + c.issues.filter((i) => i.severity === 'high').length;
  const bad = high > 0 || !c.hook.ok || !c.cliffhanger.ok || c.score < 7;
  return { state: bad ? 'fix' : 'good', high, rules: rules.length, score: c.score, at: r.at };
}

export async function reviewEpisode(d, n, { model, signal, onUsage } = {}) {
  const o = loadStudio(d).options;
  const ep = readEpisode(d, n);
  if (!ep?.shots?.length) throw new Error(`${epName(n)} is not written yet.`);
  const chars = readJson(files(d).characters, { characters: [] }).characters || [];
  const outline = readJson(files(d).outline, { outline: [] }).outline || [];
  const beat = (k) => outline.find((x) => x.episode === k);
  const first = o.languages[0];
  const prev = n > 1 ? readEpisode(d, n - 1) : null;
  const prevText = prev?.shots?.length
    ? `"${prev.title}": ${prev.summary}\nIts last two shots:\n${JSON.stringify(prev.shots.slice(-2).map((s) => ({
      id: s.id, image_prompt: s.image_prompt, video_prompt: s.video_prompt,
      dialogue: (s.dialogue || []).map((l) => ({ speaker: l.speaker, text: l.text?.[first] })),
    })))}`
    : n > 1 ? `(not written yet) Outline: ${beat(n - 1)?.beat || 'none'}` : '(this is the first episode)';
  const rules = ruleChecks(d, n);

  const out = await askClaude({
    system: SYSTEM,
    model,
    signal,
    onUsage,
    timeoutMs: 6 * 60 * 1000,
    schema,
    prompt: `Review episode ${n} of ${o.episode_count}. Target length ${o.episode_seconds}s. Languages: ${o.languages.map((l) => `${l} (${LANGUAGES[l] || l})`).join(', ')}.

Outline beat for this episode: ${beat(n) ? `"${beat(n).title}": ${beat(n).beat}` : '(none)'}
Next episode's beat: ${beat(n + 1) ? `"${beat(n + 1).title}": ${beat(n + 1).beat}` : '(this is the last episode)'}

Previous episode: ${prevText}

Characters (id: name, role. look):
${chars.map((c) => `- ${c.id}: ${c.name}, ${c.role}. LOOK: ${c.look}`).join('\n')}

${FILMABLE_RULES}

Automatic checks already found these (do not repeat them; add only what they miss):
${rules.length ? rules.map((i) => `- ${i.shot}: ${i.problem}`).join('\n') : '- nothing'}

Series bible:
${readText(files(d).bible).slice(0, 12000)}

The episode to review:
${JSON.stringify(ep)}`,
  });

  const issues = (out.issues || [])
    .filter((i) => i?.problem)
    .map((i) => ({
      shot: /^S\d+$/.test(i.shot) ? i.shot : 'episode',
      area: AREAS.includes(i.area) ? i.area : 'pacing',
      severity: ['high', 'medium', 'low'].includes(i.severity) ? i.severity : 'medium',
      problem: String(i.problem),
      fix: String(i.fix || ''),
      source: 'claude',
    }));
  const claude = {
    score: Math.max(1, Math.min(10, Number(out.score) || 1)),
    summary: String(out.summary || ''),
    hook: { ok: !!out.hook?.ok, note: String(out.hook?.note || '') },
    cliffhanger: { ok: !!out.cliffhanger?.ok, note: String(out.cliffhanger?.note || '') },
    continuity: { ok: !!out.continuity?.ok, note: String(out.continuity?.note || '') },
    issues,
  };
  fs.mkdirSync(files(d).episode(n), { recursive: true });
  writeJson(reviewFile(d, n), { hash: shotsHash(ep), at: new Date().toISOString(), claude });
  return claude;
}

/** Turn the picked issues into one instruction for the episode writer ("Claude: revise EPxx"). */
export function fixInstruction(issues) {
  const lines = issues.slice(0, 12).map((i) => `- ${i.shot}${i.area ? ` (${i.area})` : ''}: ${i.problem}${i.fix ? ` Fix: ${i.fix}` : ''}`);
  return `Fix these problems from the script review. Keep everything else the same.\n${lines.join('\n')}`.slice(0, 2000);
}

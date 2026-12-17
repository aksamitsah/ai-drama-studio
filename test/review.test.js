// Script review: the free rule checks catch real problems and stay quiet on good shots.
import './helpers.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanOptions, createProject, files, projectDir } from '../server/projects.js';
import { fixInstruction, ruleChecks, shotsHash } from '../server/review.js';
import { writeJson } from '../server/util.js';

const LOOK_A = 'Asha, 22-year-old woman, long black braid, red cotton kurta, silver nose ring';
const LOOK_P = 'Poacher, 40-year-old man, scarred hand, green cap, an old rifle slung over his shoulder';

function project(shots, opts = {}) {
  const { options } = cleanOptions({ episode_count: 3, episode_seconds: 30, languages: ['en', 'hi'], ...opts });
  const id = createProject({ idea: 'A test drama about a girl and a lost elephant.', title: `t ${Math.random()}`, options, budget: 5, vertexProject: '' });
  const d = projectDir(id);
  writeJson(files(d).characters, { characters: [
    { id: 'asha', name: 'Asha', role: 'hero', look: LOOK_A, voice: 'Kore' },
    { id: 'poacher', name: 'Poacher', role: 'villain', look: LOOK_P, voice: 'Charon' },
  ] });
  writeJson(files(d).shots(1), { title: 'Test', summary: 'Test', shots });
  return d;
}

const line = (en, hi = 'ठीक है') => ({ speaker: 'asha', emotion: 'calm', text: { en, hi } });
const shot = (id, extra = {}) => ({ id, duration: 8, characters: ['asha'], image_prompt: `Wide shot of a forest. ${LOOK_A}.`, video_prompt: 'She walks forward; slow push-in.', dialogue: [line('We go now.')], ...extra });
const goodEpisode = () => [shot('S01'), shot('S02'), shot('S03'), shot('S04', { duration: 6 })];

test('a clean episode has no notes', () => {
  const d = project(goodEpisode());
  assert.deepEqual(ruleChecks(d, 1), []);
});

test('too many words for the shot, in any language', () => {
  const long = Array(40).fill('word').join(' ');
  const d = project([shot('S01', { duration: 4, dialogue: [line('Short.', long)] }), ...goodEpisode().slice(1)]);
  const notes = ruleChecks(d, 1).filter((n) => n.area === 'dialogue');
  assert.equal(notes.length, 1);
  assert.equal(notes[0].shot, 'S01');
  assert.equal(notes[0].severity, 'high');
  assert.match(notes[0].problem, /Hindi/);
});

test('a character in frame without their look text', () => {
  const d = project([shot('S01', { image_prompt: 'Close-up of Asha by the river at dusk.' }), ...goodEpisode().slice(1)]);
  const notes = ruleChecks(d, 1).filter((n) => n.area === 'continuity');
  assert.equal(notes.length, 1);
  assert.equal(notes[0].severity, 'medium');
});

test('risky words are flagged, but a weapon that is part of a fixed look is not', () => {
  const withLook = shot('S01', { characters: ['poacher'], image_prompt: `Medium shot at night. ${LOOK_P}.`, dialogue: [] });
  const d1 = project([withLook, ...goodEpisode().slice(1)]);
  assert.equal(ruleChecks(d1, 1).filter((n) => n.area === 'filmable').length, 0);
  const d2 = project([shot('S01', { video_prompt: 'He raises a knife; fast zoom.' }), ...goodEpisode().slice(1)]);
  assert.equal(ruleChecks(d2, 1).filter((n) => n.area === 'filmable').length, 1);
});

test('episode length far from the target', () => {
  const d = project([shot('S01'), shot('S02')]); // 16s against 30s
  assert.ok(ruleChecks(d, 1).some((n) => n.shot === 'episode' && n.area === 'pacing'));
});

test('any edit changes the review fingerprint', () => {
  const a = { title: 'x', shots: goodEpisode() };
  const b = structuredClone(a);
  b.shots[2].video_prompt += ' ';
  assert.notEqual(shotsHash(a), shotsHash(b));
  assert.equal(shotsHash(a), shotsHash(structuredClone(a)));
});

test('the fix instruction stays within the writer limit', () => {
  const many = Array.from({ length: 30 }, (_, i) => ({ shot: `S0${i}`, area: 'dialogue', problem: 'x'.repeat(300), fix: 'y'.repeat(300) }));
  assert.ok(fixInstruction(many).length <= 2000);
});

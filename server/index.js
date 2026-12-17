// AI Drama Studio server. Runs on this computer only (127.0.0.1) unless HOST is set.
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import fastifyCookie from '@fastify/cookie';
import * as auth from './auth.js';
import { checkSystem, getAccounts, getSettings, saveSettings, startGoogleLogin, listGoogleProjects } from './system.js';
import {
  DEFAULT_OPTIONS, LANGUAGES, QUALITY, VOICES, cleanOptions, createProject, files, listProjects,
  loadStudio, projectDir, projectState, readEpisode, refreshConfig, saveStudio,
} from './projects.js';
import { brainstorm, writeBible, writeCharacters, writeEpisode, saveBible, saveCharacters, saveEpisode, episodeWarnings } from './writer.js';
import { fileTree, plan, runGeneration, summarize } from './generate.js';
import { fixInstruction, readReview, reviewEpisode, reviewState, ruleChecks } from './review.js';
import { cleanExportRequest, deletableVideo, exportState, forgetJoin, getBranding, logoDataUrl, runExport, saveBranding } from './export.js';
import { spawn as spawnChild } from 'node:child_process';
import { events, getJob, listJobs, startJob, stopJob } from './jobs.js';
import { APP_DIR, moveToTrash, readJson, readText } from './util.js';
import { claudeLimits, getUsage, googleBilling, recentRuns } from './usage.js';
import { refreshClaudeLimits } from './claude.js';
import { addExchange, createChat, deleteChat, getChat, linkChatToProject, listChats, projectChat, renameChat } from './chats.js';
import { INSTALLERS, enableVertex, initTools, openClaudeLogin, toolInfo } from './tools.js';
import { SAMPLES, exportStream, importUpload, installSample, listSamples, packageInfo } from './package.js';

initTools(); // before anything runs claude, python, ffmpeg or gcloud

const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT || 4317);
const app = Fastify({ logger: false, bodyLimit: 2 * 1024 * 1024 });

await app.register(fastifyCookie);
// no-cache: the browser re-checks app files on each load, so updates show without a hard refresh.
await app.register(fastifyStatic, { root: path.join(APP_DIR, 'public'), cacheControl: false, setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache') });

// ---------------------------------------------------------------- security
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
const OPEN = new Set(['/api/session', '/api/setup', '/api/login']);

app.addHook('onRequest', async (req, reply) => {
  // Refuse other host names unless HOST was set on purpose (blocks DNS-rebinding attacks).
  const host = String(req.headers.host || '').replace(/:\d+$/, '');
  if (HOST === '127.0.0.1' && !LOCAL_HOSTS.has(host)) return reply.code(403).send({ error: 'Forbidden host' });
  const url = req.url.split('?')[0];
  const isApi = url.startsWith('/api/') || url.startsWith('/files/');
  if (!isApi) return;
  // State-changing requests must carry our header: other websites cannot add it without CORS, which we never allow.
  if (req.method !== 'GET' && req.headers['x-studio'] !== '1') return reply.code(403).send({ error: 'Missing x-studio header' });
  if (OPEN.has(url)) return;
  const user = auth.sessionUser(req.cookies[auth.COOKIE]);
  if (!user) return reply.code(401).send({ error: 'Please log in.' });
  req.user = user;
});

const bad = (reply, msg, code = 400) => reply.code(code).send({ error: msg });

function getProject(req, reply) {
  const d = projectDir(req.params.id);
  if (!d) {
    bad(reply, 'Project not found.', 404);
    return null;
  }
  return d;
}

// ---------------------------------------------------------------- session
app.get('/api/session', async (req) => ({
  needsSetup: auth.needsSetup(),
  user: auth.sessionUser(req.cookies[auth.COOKIE]),
}));

app.post('/api/setup', async (req, reply) => {
  if (!auth.needsSetup()) return bad(reply, 'An account already exists. Log in instead.', 409);
  const { username, password } = req.body || {};
  try {
    auth.createUser(username, password);
  } catch (e) {
    return bad(reply, e.message);
  }
  reply.setCookie(auth.COOKIE, auth.startSession(username), auth.cookieOptions);
  return { user: username };
});

app.post('/api/login', async (req, reply) => {
  const { username, password } = req.body || {};
  const user = auth.checkPassword(String(username || ''), password);
  if (!user) {
    await new Promise((r) => setTimeout(r, 600));
    return bad(reply, 'Wrong username or password.', 401);
  }
  reply.setCookie(auth.COOKIE, auth.startSession(user), auth.cookieOptions);
  return { user };
});

app.post('/api/logout', async (req, reply) => {
  auth.endSession(req.cookies[auth.COOKIE]);
  reply.clearCookie(auth.COOKIE, { path: '/' });
  return { ok: true };
});

// ---------------------------------------------------------------- settings and system
app.get('/api/system', async () => checkSystem());
app.get('/api/accounts', async () => ({ ...(await getAccounts()), limits: claudeLimits() }));

// Usage: Claude plan limits (last seen), app totals, Google billing account for the current project.
app.get('/api/usage', async () => {
  const s = getSettings();
  const projects = listProjects().map((p) => ({ id: p.id, title: p.title, spent_usd: p.spent_usd, budget_usd: p.budget_usd }));
  return { ...getUsage(), projects, runs: recentRuns(30), billing: await googleBilling(s.vertex_project), google_project: s.vertex_project };
});
app.post('/api/usage/refresh', async (req, reply) => {
  try {
    await refreshClaudeLimits();
  } catch (e) {
    return bad(reply, e.message, 502);
  }
  return getUsage();
});
app.get('/api/settings', async () => getSettings());
app.put('/api/settings', async (req) => {
  const s = saveSettings(req.body || {});
  // Projects without a Google project yet pick up the new one.
  for (const p of listProjects()) {
    const d = projectDir(p.id);
    const cfg = readJson(files(d).config, {});
    if (!cfg.vertex_project || cfg.vertex_project === 'YOUR_PROJECT_ID') refreshConfig(d, s.vertex_project);
  }
  return s;
});
app.post('/api/google/login', async () => startGoogleLogin());

// ---------------------------------------------------------------- setup: install missing tools, no admin rights
const TOOL_NAMES = { python: 'Python 3', gcloud: 'Google Cloud CLI', claude: 'Claude Code' };
function setupJob(reply, title, fn) {
  try {
    return startJob({ projectId: null, projectDir: null, type: 'setup', title, lockKey: 'setup', fn });
  } catch (e) {
    return bad(reply, e.message, 409);
  }
}
app.post('/api/setup/install', async (req, reply) => {
  const tool = req.body?.tool;
  if (!INSTALLERS[tool]) return bad(reply, 'Unknown tool.');
  return setupJob(reply, `Install ${TOOL_NAMES[tool]}`, async (job) => {
    job.progress(0, 1);
    await INSTALLERS[tool]((l) => job.log(l));
    job.log(`${TOOL_NAMES[tool]} is ready.`);
    job.progress(1, 1);
  });
});
// Everything at once: install what is missing, turn on Vertex AI, then open the two sign-ins.
app.post('/api/setup/auto', async (req, reply) => {
  return setupJob(reply, 'Set up everything', async (job) => {
    const log = (l) => job.log(l);
    const sys = await checkSystem();
    const todo = [
      !sys.python.ok && 'python',
      !sys.gcloud.ok && 'gcloud',
      !sys.claude.ok && 'claude',
    ].filter(Boolean);
    const steps = todo.length + 2;
    job.progress(0, steps);
    if (!sys.ffmpeg.ok) log('ffmpeg is missing and is not built in here. Mac: brew install ffmpeg · Windows: winget install ffmpeg');
    if (!todo.length) log('All tools are already installed.');
    for (const [i, t] of todo.entries()) {
      if (job.signal.aborted) throw new Error('Stopped.');
      log(`— ${TOOL_NAMES[t]} —`);
      await INSTALLERS[t](log);
      job.progress(i + 1, steps);
    }
    const after = await checkSystem();
    log('— sign-ins —');
    if (!after.claudeLogin.ok && after.claude.ok) log(openClaudeLogin().detail);
    else if (after.claudeLogin.ok) log(`Claude: ${after.claudeLogin.detail}`);
    if (!after.googleAuth.ok && after.gcloud.ok) log(startGoogleLogin().detail);
    else if (after.googleAuth.ok) log(`Google: ${after.googleAuth.detail}`);
    job.progress(todo.length + 1, steps);
    const project = getSettings().vertex_project;
    if (after.googleAuth.ok && project) {
      log('— Vertex AI —');
      try {
        await enableVertex(project, log);
      } catch (e) {
        log(`Could not turn on Vertex AI: ${e.message}. Check that billing is on for ${project}.`);
      }
    } else if (!project) {
      log('Next: sign in to Google, then pick your Google Cloud project in Settings.');
    }
    job.progress(steps, steps);
    log('Setup finished. Press Check again to refresh the list.');
  });
});
app.post('/api/setup/claude-login', async () => openClaudeLogin());
app.post('/api/setup/vertex', async (req, reply) => {
  const project = getSettings().vertex_project;
  if (!project) return bad(reply, 'Pick your Google Cloud project first.');
  return setupJob(reply, `Turn on Vertex AI for ${project}`, async (job) => {
    job.progress(0, 1);
    await enableVertex(project, (l) => job.log(l));
    job.progress(1, 1);
  });
});
app.get('/api/setup/info', async () => toolInfo());
app.get('/api/google/projects', async () => listGoogleProjects());
app.get('/api/meta', async () => ({ languages: LANGUAGES, quality: QUALITY, voices: VOICES, defaults: DEFAULT_OPTIONS }));

// ---------------------------------------------------------------- idea chats (saved in data/chats/)
const assistantText = (m) =>
  m.content + (m.ideas?.length ? `\nIdeas I offered:\n${m.ideas.map((i, k) => `${k + 1}. ${i.title}: ${i.logline}`).join('\n')}` : '');

app.get('/api/chats', async () => listChats());
app.post('/api/chats', async (req) => createChat(req.body?.messages)); // empty chat, or an import from the browser
app.get('/api/chats/:cid', async (req, reply) => getChat(req.params.cid) || bad(reply, 'Chat not found.', 404));
app.put('/api/chats/:cid', async (req, reply) => {
  const c = getChat(req.params.cid);
  if (!c) return bad(reply, 'Chat not found.', 404);
  if (typeof req.body?.title !== 'string' || !req.body.title.trim()) return bad(reply, 'Give the chat a name.');
  return renameChat(c, req.body.title);
});
app.delete('/api/chats/:cid', async (req, reply) => (deleteChat(req.params.cid) ? { ok: true } : bad(reply, 'Chat not found.', 404)));

let brainstorming = 0;
const chatBusy = new Set();
app.post('/api/brainstorm', async (req, reply) => {
  const { chat_id, text, options } = req.body || {};
  const msg = typeof text === 'string' ? text.trim().slice(0, 4000) : '';
  if (!msg) return bad(reply, 'Type a message first.');
  const chat = chat_id ? getChat(chat_id) : createChat();
  if (!chat) return bad(reply, 'Chat not found.', 404);
  if (chat.messages.length >= 40) return bad(reply, 'This chat is full. Start a new chat (your ideas stay in History).');
  if (chatBusy.has(chat.id)) return bad(reply, 'Claude is still answering in this chat.', 429);
  if (brainstorming >= 2) return bad(reply, 'Claude is still answering. Wait a moment.', 429);
  brainstorming++;
  chatBusy.add(chat.id);
  try {
    const messages = [...chat.messages.map((m) => ({ role: m.role, content: m.role === 'user' ? m.content : assistantText(m) })), { role: 'user', content: msg }];
    const answer = await brainstorm(messages, options, { model: getSettings().claude_model });
    return addExchange(chat, msg, answer);
  } catch (e) {
    if (!chat.messages.length) deleteChat(chat.id); // don't keep an empty chat from a failed first message
    return bad(reply, e.message, 502);
  } finally {
    brainstorming--;
    chatBusy.delete(chat.id);
  }
});

// ---------------------------------------------------------------- projects
app.get('/api/projects', async () => listProjects());

app.post('/api/projects', async (req, reply) => {
  const { idea, title, options, budget_usd, chat_id } = req.body || {};
  if (typeof idea !== 'string' || idea.trim().length < 10) return bad(reply, 'Describe your idea in at least a sentence.');
  const { options: o, error } = cleanOptions(options);
  if (error) return bad(reply, error);
  const s = getSettings();
  const budget = Number.isFinite(Number(budget_usd)) && Number(budget_usd) >= 0 ? Number(budget_usd) : s.default_budget_usd;
  const id = createProject({ idea: idea.slice(0, 4000), title: String(title || '').slice(0, 120), options: o, budget, vertexProject: s.vertex_project });
  const chat = chat_id ? getChat(chat_id) : null;
  if (chat) linkChatToProject(chat, id, projectDir(id));
  return { id };
});

app.get('/api/projects/:id', async (req, reply) => {
  const d = getProject(req, reply);
  if (!d) return;
  const chat = projectChat(d);
  const state = projectState(d);
  for (const e of state.episodes) e.review = e.written ? reviewState(d, e.n) : null;
  return { ...state, jobs: listJobs(req.params.id), idea_chat: chat ? { id: chat.id, title: chat.title, messages: chat.messages.length } : null };
});

app.put('/api/projects/:id/options', async (req, reply) => {
  const d = getProject(req, reply);
  if (!d) return;
  const st = loadStudio(d);
  const { options: o, error } = cleanOptions(req.body?.options || {}, st.options);
  if (error) return bad(reply, error);
  // Languages and episode count shape the scripts: warn the browser, but allow it.
  st.options = o;
  const b = Number(req.body?.budget_usd);
  if (Number.isFinite(b) && b >= 0) st.budget_usd = b;
  if (typeof req.body?.idea === 'string' && req.body.idea.trim()) st.idea = req.body.idea.trim().slice(0, 4000);
  st.updated = new Date().toISOString();
  saveStudio(d, st);
  refreshConfig(d, getSettings().vertex_project);
  return projectState(d);
});

// Story text: read and hand-edit ("write it myself").
// Every file the project should have, with done / making / failed / pending (live during a run).
app.get('/api/projects/:id/files', async (req, reply) => {
  const d = getProject(req, reply);
  if (!d) return;
  const latest = listJobs(req.params.id).find((j) => j.type === 'generate');
  return fileTree(d, latest);
});

// Show a folder of this project in Finder / Explorer (this app runs on your own computer).
app.post('/api/projects/:id/reveal', async (req, reply) => {
  const d = getProject(req, reply);
  if (!d) return;
  const full = path.resolve(d, String(req.body?.path || '.'));
  if (full !== d && !full.startsWith(d + path.sep)) return bad(reply, 'Outside the project folder.');
  let target = full;
  while (!fs.existsSync(target) && target !== d) target = path.dirname(target);
  const [cmd, args] = process.platform === 'darwin' ? ['open', [target]] : process.platform === 'win32' ? ['explorer', [target]] : ['xdg-open', [target]];
  spawnChild(cmd, args, { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
  return { opened: path.relative(d, target) || '.' };
});

app.get('/api/projects/:id/idea-chat', async (req, reply) => {
  const d = getProject(req, reply);
  if (!d) return;
  return projectChat(d) || bad(reply, 'This drama was not made from a chat.', 404);
});

app.get('/api/projects/:id/bible', async (req, reply) => {
  const d = getProject(req, reply);
  if (!d) return;
  return { markdown: readText(files(d).bible), outline: readJson(files(d).outline, { outline: [] }).outline };
});
app.put('/api/projects/:id/bible', async (req, reply) => {
  const d = getProject(req, reply);
  if (!d) return;
  const { markdown, outline } = req.body || {};
  if (typeof markdown !== 'string' || !markdown.trim()) return bad(reply, 'The story is empty.');
  const clean = Array.isArray(outline)
    ? outline.map((e, i) => ({ episode: i + 1, title: String(e.title || ''), beat: String(e.beat || '') }))
    : undefined;
  saveBible(d, markdown, clean);
  return { ok: true };
});

app.get('/api/projects/:id/characters', async (req, reply) => {
  const d = getProject(req, reply);
  if (!d) return;
  return readJson(files(d).characters, { characters: [] });
});
app.put('/api/projects/:id/characters', async (req, reply) => {
  const d = getProject(req, reply);
  if (!d) return;
  try {
    saveCharacters(d, req.body);
  } catch (e) {
    return bad(reply, e.message);
  }
  return { ok: true };
});

const epNum = (req, d) => {
  const n = Number(req.params.n);
  return Number.isInteger(n) && n >= 1 && n <= loadStudio(d).options.episode_count ? n : null;
};

app.get('/api/projects/:id/episodes/:n', async (req, reply) => {
  const d = getProject(req, reply);
  if (!d) return;
  const n = epNum(req, d);
  if (!n) return bad(reply, 'No such episode.', 404);
  return { episode: readEpisode(d, n), warnings: episodeWarnings(d, n), review: { rules: ruleChecks(d, n), claude: readReview(d, n), state: reviewState(d, n) } };
});
app.put('/api/projects/:id/episodes/:n', async (req, reply) => {
  const d = getProject(req, reply);
  if (!d) return;
  const n = epNum(req, d);
  if (!n) return bad(reply, 'No such episode.', 404);
  try {
    saveEpisode(d, n, req.body);
  } catch (e) {
    return bad(reply, e.message);
  }
  return { ok: true, warnings: episodeWarnings(d, n) };
});

// ---------------------------------------------------------------- Claude writing jobs
// what: bible | characters | episode | rest (everything not written yet, in order)
app.post('/api/projects/:id/write', async (req, reply) => {
  const d = getProject(req, reply);
  if (!d) return;
  const { what, n, instruction } = req.body || {};
  const model = getSettings().claude_model;
  const st = loadStudio(d);
  const instr = typeof instruction === 'string' ? instruction.slice(0, 2000) : '';
  let title;
  let fn;
  if (what === 'bible') {
    title = instr ? 'Claude: revise story' : 'Claude: develop story';
    fn = async (job) => {
      job.progress(0, 1);
      job.log('Claude is writing the series bible and episode outline…');
      const out = await writeBible(d, { instruction: instr, model, signal: job.signal, onUsage: job.claudeUsage });
      job.log(`Done: "${out.title}" with ${out.outline.length} episodes outlined.`);
      job.progress(1, 1);
    };
  } else if (what === 'characters') {
    if (!fs.existsSync(files(d).bible)) return bad(reply, 'Write the story first.');
    title = instr ? 'Claude: revise characters' : 'Claude: create characters';
    fn = async (job) => {
      job.progress(0, 1);
      job.log('Claude is creating the characters…');
      const out = await writeCharacters(d, { instruction: instr, model, signal: job.signal, onUsage: job.claudeUsage });
      job.log(`Done: ${out.characters.map((c) => c.name).join(', ')}.`);
      job.progress(1, 1);
    };
  } else if (what === 'episode') {
    const k = Number(n);
    if (!Number.isInteger(k) || k < 1 || k > st.options.episode_count) return bad(reply, 'No such episode.');
    title = `Claude: ${instr ? 'revise' : 'write'} EP${String(k).padStart(2, '0')}`;
    fn = async (job) => {
      job.progress(0, 1);
      job.log(`Claude is writing episode ${k}…`);
      const out = await writeEpisode(d, k, { instruction: instr, model, signal: job.signal, onUsage: job.claudeUsage });
      job.log(`Done: "${out.title}", ${out.shots.length} shots.`);
      for (const w of episodeWarnings(d, k)) job.log(`note: ${w}`);
      job.progress(1, 1);
    };
  } else if (what === 'rest') {
    title = 'Claude: write the whole series';
    fn = async (job) => {
      const todo = [];
      if (!fs.existsSync(files(d).bible)) todo.push('bible');
      if (!readJson(files(d).characters, { characters: [] }).characters.length) todo.push('characters');
      for (let k = 1; k <= st.options.episode_count; k++) if (!readEpisode(d, k)?.shots?.length) todo.push(k);
      job.progress(0, todo.length);
      for (const [i, t] of todo.entries()) {
        if (job.signal.aborted) throw new Error('Stopped.');
        if (t === 'bible') {
          job.log('Writing the story bible and outline…');
          await writeBible(d, { model, signal: job.signal, onUsage: job.claudeUsage });
        } else if (t === 'characters') {
          job.log('Creating the characters…');
          await writeCharacters(d, { model, signal: job.signal, onUsage: job.claudeUsage });
        } else {
          job.log(`Writing episode ${t}…`);
          const out = await writeEpisode(d, t, { model, signal: job.signal, onUsage: job.claudeUsage });
          job.log(`  EP${String(t).padStart(2, '0')}: "${out.title}", ${out.shots.length} shots`);
        }
        job.progress(i + 1, todo.length);
      }
      job.log('All writing done. Next: Generate (shows the cost first).');
    };
  } else {
    return bad(reply, 'Unknown writing step.');
  }
  try {
    return startJob({ projectId: req.params.id, projectDir: d, type: 'write', title, lockKey: `write:${req.params.id}`, fn });
  } catch (e) {
    return bad(reply, e.message, 409);
  }
});

// ---------------------------------------------------------------- script review (free checks + Claude, before paying)
// body: {episodes: [n], force}: reviews each written episode whose review is missing or out of date (all with force).
app.post('/api/projects/:id/review', async (req, reply) => {
  const d = getProject(req, reply);
  if (!d) return;
  const max = loadStudio(d).options.episode_count;
  const asked = [...new Set((Array.isArray(req.body?.episodes) ? req.body.episodes : []).map(Number))]
    .filter((n) => Number.isInteger(n) && n >= 1 && n <= max && readEpisode(d, n)?.shots?.length)
    .sort((a, b) => a - b);
  const todo = req.body?.force ? asked : asked.filter((n) => !readReview(d, n)?.fresh);
  if (!asked.length) return bad(reply, 'Pick at least one written episode.');
  if (!todo.length) return bad(reply, 'Those episodes already have an up-to-date review.');
  const model = getSettings().claude_model;
  const names = todo.map((n) => `EP${String(n).padStart(2, '0')}`);
  const title = `Claude: review ${names.length > 3 ? `${names[0]}–${names.at(-1)} (${names.length} episodes)` : names.join(', ')}`;
  try {
    return startJob({
      projectId: req.params.id,
      projectDir: d,
      type: 'write',
      title,
      lockKey: `write:${req.params.id}`,
      fn: async (job) => {
        job.progress(0, todo.length);
        const failed = [];
        for (const [i, n] of todo.entries()) {
          if (job.signal.aborted) throw new Error('Stopped.');
          const name = names[i];
          job.log(`Reviewing ${name}…`);
          try {
            const c = await reviewEpisode(d, n, { model, signal: job.signal, onUsage: job.claudeUsage });
            const rules = ruleChecks(d, n);
            const high = [...rules, ...c.issues].filter((x) => x.severity === 'high').length;
            job.log(`  ${name}: ${c.score}/10 · hook ${c.hook.ok ? 'ok' : 'weak'} · cliffhanger ${c.cliffhanger.ok ? 'ok' : 'weak'} · ${c.issues.length + rules.length} notes${high ? `, ${high} serious` : ''}`);
          } catch (e) {
            if (job.signal.aborted) throw e;
            failed.push(name);
            job.log(`  ${name}: review failed: ${e.message}`);
          }
          job.progress(i + 1, todo.length);
        }
        if (failed.length) throw new Error(`Review failed for ${failed.join(', ')}.`);
        job.log('Review done. Open an episode to see the notes, or fix them with Claude.');
      },
    });
  } catch (e) {
    return bad(reply, e.message, 409);
  }
});

// Fix picked review notes: one "revise EPxx" writing job with the notes as the instruction.
app.post('/api/projects/:id/episodes/:n/fix', async (req, reply) => {
  const d = getProject(req, reply);
  if (!d) return;
  const n = epNum(req, d);
  if (!n) return bad(reply, 'No such episode.', 404);
  const picks = (Array.isArray(req.body?.issues) ? req.body.issues : [])
    .filter((i) => i && typeof i.problem === 'string')
    .map((i) => ({ shot: String(i.shot || 'episode').slice(0, 12), area: String(i.area || '').slice(0, 20), problem: i.problem.slice(0, 400), fix: String(i.fix || '').slice(0, 400) }));
  if (!picks.length) return bad(reply, 'Tick at least one note to fix.');
  const instruction = fixInstruction(picks);
  const model = getSettings().claude_model;
  const name = `EP${String(n).padStart(2, '0')}`;
  try {
    return startJob({
      projectId: req.params.id,
      projectDir: d,
      type: 'write',
      title: `Claude: fix ${picks.length} note${picks.length > 1 ? 's' : ''} in ${name}`,
      lockKey: `write:${req.params.id}`,
      fn: async (job) => {
        job.progress(0, 1);
        job.log(`Claude is fixing ${name}:\n${instruction}`);
        const out = await writeEpisode(d, n, { instruction, model, signal: job.signal, onUsage: job.claudeUsage });
        job.log(`Done: "${out.title}", ${out.shots.length} shots. Review it again to check.`);
        job.progress(1, 1);
      },
    });
  } catch (e) {
    return bad(reply, e.message, 409);
  }
});

// ---------------------------------------------------------------- paid generation: estimate, then approve
const approvals = new Map(); // token -> { projectId, episodes, total, expires }

function parseEpisodes(d, list) {
  const max = loadStudio(d).options.episode_count;
  const eps = [...new Set((Array.isArray(list) ? list : []).map(Number))].filter((n) => Number.isInteger(n) && n >= 1 && n <= max);
  return eps.sort((a, b) => a - b);
}

app.post('/api/projects/:id/estimate', async (req, reply) => {
  const d = getProject(req, reply);
  if (!d) return;
  const eps = parseEpisodes(d, req.body?.episodes);
  if (!eps.length) return bad(reply, 'Pick at least one episode.');
  const p = plan(d, eps);
  const st = loadStudio(d);
  const token = crypto.randomBytes(16).toString('hex');
  approvals.set(token, { projectId: req.params.id, episodes: eps, total: p.total, expires: Date.now() + 15 * 60e3 });
  const remaining = Math.max(0, (st.budget_usd ?? 0) - (st.spent_usd ?? 0));
  return {
    token,
    episodes: eps,
    total: p.total,
    breakdown: summarize(p.items),
    items: p.items.map(({ args, ...i }) => ({ ...i, usd: Math.round(i.usd * 1000) / 1000 })),
    blocked: p.blocked,
    warnings: p.warnings,
    budget_usd: st.budget_usd,
    spent_usd: st.spent_usd,
    over_budget: p.total > remaining + 1e-9,
    reviews: eps.map((n) => ({ n, ...(reviewState(d, n) || { state: 'none' }) })),
    google_project: readJson(files(d).config, {}).vertex_project,
  };
});

app.post('/api/projects/:id/generate', async (req, reply) => {
  const d = getProject(req, reply);
  if (!d) return;
  const a = approvals.get(req.body?.token);
  if (!a || a.projectId !== req.params.id || a.expires < Date.now()) {
    return bad(reply, 'This estimate expired. Get a new estimate first.', 409);
  }
  approvals.delete(req.body.token);
  const p = plan(d, a.episodes);
  if (p.total > a.total + 0.01) return bad(reply, `The cost changed to $${p.total.toFixed(2)}. Get a new estimate.`, 409);
  const st = loadStudio(d);
  if (p.total > Math.max(0, st.budget_usd - st.spent_usd) + 1e-9) {
    return bad(reply, `Over budget: $${p.total.toFixed(2)} needed, $${(st.budget_usd - st.spent_usd).toFixed(2)} left. Raise the budget in Options.`, 402);
  }
  const cfg = readJson(files(d).config, {});
  if (!cfg.vertex_project || cfg.vertex_project === 'YOUR_PROJECT_ID') return bad(reply, 'Set your Google Cloud project in Settings first.');
  const names = a.episodes.map((n) => `EP${String(n).padStart(2, '0')}`);
  const title = `Generate ${names.length > 3 ? `${names[0]}–${names.at(-1)} (${names.length} episodes)` : names.join(', ')} · approved $${a.total.toFixed(2)}`;
  try {
    return startJob({
      projectId: req.params.id,
      projectDir: d,
      type: 'generate',
      title,
      lockKey: `gen:${req.params.id}`,
      fn: (job) => runGeneration(d, a.episodes, job, getSettings().max_parallel),
    });
  } catch (e) {
    return bad(reply, e.message, 409);
  }
});

// ---------------------------------------------------------------- export: label on every episode + full series (free, ffmpeg)
app.get('/api/projects/:id/export', async (req, reply) => {
  const d = getProject(req, reply);
  if (!d) return;
  const b = getBranding(d);
  return { branding: b, logo: b.logo ? { name: b.logo.name, data: logoDataUrl(d) } : null, ...exportState(d) };
});

// Label settings, the logo, and the label pictures the browser drew (logo and pictures make this body large).
app.put('/api/projects/:id/branding', { bodyLimit: 40 * 1024 * 1024 }, async (req, reply) => {
  const d = getProject(req, reply);
  if (!d) return;
  const r = saveBranding(d, req.body || {}, loadStudio(d).options.episode_count);
  if (r.error) return bad(reply, r.error);
  return r;
});

app.post('/api/projects/:id/export', async (req, reply) => {
  const d = getProject(req, reply);
  if (!d) return;
  const r = cleanExportRequest(d, req.body || {});
  if (r.error) return bad(reply, r.error);
  const langs = Object.keys(r.byLang).join(', ');
  const title = r.action === 'label' ? `Add label: ${r.count} video${r.count > 1 ? 's' : ''} (${langs}) · free` : `Join ${r.count} videos (${langs}) · free`;
  try {
    return startJob({
      projectId: req.params.id,
      projectDir: d,
      type: 'export',
      title,
      lockKey: `gen:${req.params.id}`,
      fn: (job) => {
        job.log(`— ${r.action === 'label' ? 'adding label' : 'joining'} (free, on this computer) —`);
        return runExport(d, r, job);
      },
    });
  } catch (e) {
    return bad(reply, e.message, 409);
  }
});

// Delete one video (finished episode, labelled copy or joined video): it goes to the system Trash, so it can be restored.
app.post('/api/projects/:id/delete-video', async (req, reply) => {
  const d = getProject(req, reply);
  if (!d) return;
  if (listJobs(req.params.id).some((j) => j.status === 'running')) return bad(reply, 'Something is running for this project. Wait for it to finish first.', 409);
  const v = deletableVideo(d, req.body?.file);
  if (v.error) return bad(reply, v.error);
  const r = await moveToTrash(v.file);
  const srt = v.file.replace(/\.mp4$/, '.srt');
  if (fs.existsSync(srt)) await moveToTrash(srt);
  if (v.kind === 'joined') forgetJoin(d, v.file);
  return { deleted: path.basename(v.file), kind: v.kind, where: r.where };
});

// Delete a whole project folder: it goes to the system Trash. The browser must send the exact title back.
// ---------------------------------------------------------------- drama packages: export / import / samples
// Export streams a .drama.zip of the whole project (no copy on disk). Query: exports=0|1, work=0|1, clean=0|1.
app.get('/api/projects/:id/package-info', async (req, reply) => {
  const d = getProject(req, reply);
  if (!d) return;
  return packageInfo(d);
});
app.get('/api/projects/:id/package', async (req, reply) => {
  const d = getProject(req, reply);
  if (!d) return;
  const q = req.query || {};
  const sample = SAMPLES.some((s) => s.id === q.sample) ? q.sample : null;
  const x = exportStream(d, { exports: q.exports !== '0', work: q.work === '1', clean: q.clean === '1' || !!sample, sample });
  req.raw.on('close', () => {
    if (!reply.raw.writableFinished) x.stop(); // download cancelled: stop packing
  });
  reply.header('Content-Type', 'application/zip');
  reply.header('Content-Disposition', `attachment; filename="${x.filename}"`);
  reply.header('Cache-Control', 'no-store');
  return reply.send(x.stream);
});

// Import: the browser sends the .zip as the raw request body.
app.addContentTypeParser('application/octet-stream', (req, payload, done) => done(null, payload));
app.post('/api/import', { bodyLimit: 64 * 1024 ** 3 }, async (req, reply) => {
  try {
    return await importUpload(req.body);
  } catch (e) {
    return bad(reply, e.message);
  }
});

app.get('/api/samples', async () => listSamples());
app.post('/api/samples/:sid/install', async (req, reply) => {
  const s = SAMPLES.find((x) => x.id === req.params.sid);
  if (!s) return bad(reply, 'No such sample.', 404);
  try {
    return startJob({ projectId: null, projectDir: null, type: 'import', title: `Download sample: ${s.title}`, lockKey: 'import', fn: (job) => installSample(s.id, job) });
  } catch (e) {
    return bad(reply, e.message, 409);
  }
});

app.post('/api/projects/:id/delete', async (req, reply) => {
  const d = getProject(req, reply);
  if (!d) return;
  const st = loadStudio(d);
  if (String(req.body?.confirm || '').trim() !== st.title) return bad(reply, 'Type the project name exactly to delete it.');
  if (listJobs(req.params.id).some((j) => j.status === 'running')) return bad(reply, 'Something is running for this project. Stop it first.', 409);
  const r = await moveToTrash(d);
  return { deleted: st.title, where: r.where };
});

// ---------------------------------------------------------------- jobs and live updates
app.get('/api/jobs', async (req) => listJobs(req.query.project));
app.get('/api/jobs/:jid', async (req, reply) => getJob(req.params.jid) || bad(reply, 'No such job.', 404));
app.post('/api/jobs/:jid/stop', async (req) => ({ stopped: stopJob(req.params.jid) }));

app.get('/api/events', (req, reply) => {
  reply.hijack();
  const res = reply.raw;
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  const send = (type) => (data) => res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
  const handlers = { job: send('job'), log: send('log'), finished: send('finished') };
  for (const [k, h] of Object.entries(handlers)) events.on(k, h);
  const ping = setInterval(() => res.write(': ping\n\n'), 25000);
  req.raw.on('close', () => {
    clearInterval(ping);
    for (const [k, h] of Object.entries(handlers)) events.off(k, h);
  });
});

// ---------------------------------------------------------------- media files (images, clips, finished episodes)
const MEDIA = { '.png': 'image/png', '.jpg': 'image/jpeg', '.mp4': 'video/mp4', '.wav': 'audio/wav', '.srt': 'text/plain; charset=utf-8' };
app.get('/files/:id/*', async (req, reply) => {
  const d = projectDir(req.params.id);
  if (!d) return bad(reply, 'Not found', 404);
  const rel = String(req.params['*'] || '');
  const full = path.resolve(d, rel);
  const type = MEDIA[path.extname(full).toLowerCase()];
  if (!full.startsWith(d + path.sep) || !type || !fs.existsSync(full)) return bad(reply, 'Not found', 404);
  const stat = fs.statSync(full);
  const range = req.headers.range;
  reply.header('Content-Type', type).header('Accept-Ranges', 'bytes').header('Cache-Control', 'no-cache');
  const m = range && /bytes=(\d*)-(\d*)/.exec(range);
  if (m) {
    const start = m[1] ? Number(m[1]) : 0;
    const end = m[2] ? Math.min(Number(m[2]), stat.size - 1) : stat.size - 1;
    if (start > end) return reply.code(416).send();
    reply.code(206).header('Content-Range', `bytes ${start}-${end}/${stat.size}`).header('Content-Length', end - start + 1);
    return reply.send(fs.createReadStream(full, { start, end }));
  }
  reply.header('Content-Length', stat.size);
  return reply.send(fs.createReadStream(full));
});

app.setNotFoundHandler((req, reply) => {
  if (req.url.startsWith('/api/') || req.url.startsWith('/files/')) return bad(reply, 'Not found', 404);
  return reply.sendFile('index.html');
});

await app.listen({ host: HOST, port: PORT });
console.log(`AI Drama Studio is running: http://localhost:${PORT}`);

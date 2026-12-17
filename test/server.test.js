// Starts the real server on a free port with empty folders and checks the safety rules over HTTP:
// local-only host, the x-studio header, login on every API route, and no spending without an approved estimate.
import { TMP } from './helpers.js';
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let child;
let base;
let cookie = '';

const freePort = () => new Promise((resolve) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => {
    const { port } = s.address();
    s.close(() => resolve(port));
  });
});

async function call(url, { method = 'GET', body, headers = {}, studio = true, auth = true } = {}) {
  const res = await fetch(base + url, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(studio ? { 'x-studio': '1' } : {}),
      ...(auth && cookie ? { cookie } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const set = res.headers.get('set-cookie');
  if (set) cookie = set.split(';')[0];
  let json = null;
  try {
    json = await res.json();
  } catch {}
  return { status: res.status, json };
}

before(async () => {
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, ['server/index.js'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DRAMA_STUDIO_DATA: path.join(TMP, 'sdata'), DRAMA_STUDIO_PROJECTS: path.join(TMP, 'sprojects'), DRAMA_STUDIO_TOOLS: path.join(TMP, 'stools') },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`server did not start:\n${out}`)), 20000);
    const onData = (d) => {
      out += d;
      if (out.includes('is running')) {
        clearTimeout(timer);
        resolve();
      }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('exit', (code) => reject(new Error(`server exited (${code}):\n${out}`)));
  });
});

after(() => child?.kill());

test('a fresh install asks to create the first account', async () => {
  const r = await call('/api/session');
  assert.equal(r.status, 200);
  assert.equal(r.json.needsSetup, true);
});

test('other host names are refused (DNS rebinding)', async () => {
  // fetch() won't send a custom Host header, so use a raw request.
  const { port } = new URL(base);
  const status = await new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: '/api/session', headers: { host: 'evil.example.com' } }, (res) => {
      res.resume();
      resolve(res.statusCode);
    }).on('error', reject);
  });
  assert.equal(status, 403);
});

test('changes without the x-studio header are refused', async () => {
  const r = await call('/api/setup', { method: 'POST', body: { username: 'tester', password: 'x'.repeat(16) }, studio: false });
  assert.equal(r.status, 403);
});

test('API routes need a login', async () => {
  for (const url of ['/api/projects', '/api/settings', '/api/system', '/api/jobs']) {
    const r = await call(url, { auth: false });
    assert.equal(r.status, 401, url);
  }
  const install = await call('/api/setup/install', { method: 'POST', body: { tool: 'python' }, auth: false });
  assert.equal(install.status, 401, 'tool installs need a login too');
});

test('create the account, then nothing is spent without an approved estimate', async () => {
  const pw = `T-${Math.random().toString(36).slice(2)}-${Date.now()}`;
  const setup = await call('/api/setup', { method: 'POST', body: { username: 'tester', password: pw } });
  assert.equal(setup.status, 200);
  assert.ok(cookie, 'got a session cookie');
  const again = await call('/api/setup', { method: 'POST', body: { username: 'other', password: pw } });
  assert.equal(again.status, 409, 'only one first-run account');

  const p = await call('/api/projects', { method: 'POST', body: { idea: 'A girl hides an orphaned elephant calf from hunters.', options: { episode_count: 2, episode_seconds: 30, languages: ['en'] } } });
  assert.equal(p.status, 200);
  const id = p.json.id;

  const gen = await call(`/api/projects/${id}/generate`, { method: 'POST', body: { token: 'made-up' } });
  assert.equal(gen.status, 409, 'generate without a fresh estimate is refused');
  assert.match(gen.json.error, /estimate/i);

  const est = await call(`/api/projects/${id}/estimate`, { method: 'POST', body: { episodes: [] } });
  assert.equal(est.status, 400, 'an estimate needs episodes');
});

test('unknown or unsafe project ids are not found', async () => {
  for (const id of ['nope', '..', '..%2F..%2Fdata']) {
    const r = await call(`/api/projects/${id}`);
    assert.equal(r.status, 404, id);
  }
});

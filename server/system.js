// App settings, and checks for the tools the app drives: Claude Code, gcloud, Python, ffmpeg.
import path from 'node:path';
import spawn from 'cross-spawn';
import { DATA_DIR, PYTHON, readJson, run, writeJson } from './util.js';
import { toolInfo } from './tools.js';

const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');

export const DEFAULT_SETTINGS = {
  vertex_project: '',
  claude_model: 'sonnet', // passed to `claude --model`; "opus" writes better, uses more of your plan
  max_parallel: 4, // Veo / image requests sent at the same time
  default_budget_usd: 25,
};

export function getSettings() {
  return { ...DEFAULT_SETTINGS, ...readJson(SETTINGS_FILE, {}) };
}

export function saveSettings(patch) {
  const cur = getSettings();
  const next = { ...cur };
  if (typeof patch.vertex_project === 'string') next.vertex_project = patch.vertex_project.trim();
  if (['sonnet', 'opus', 'haiku'].includes(patch.claude_model)) next.claude_model = patch.claude_model;
  const mp = Number(patch.max_parallel);
  if (Number.isInteger(mp) && mp >= 1 && mp <= 16) next.max_parallel = mp;
  const b = Number(patch.default_budget_usd);
  if (Number.isFinite(b) && b >= 0) next.default_budget_usd = b;
  writeJson(SETTINGS_FILE, next);
  return next;
}

async function version(cmd, args) {
  const r = await run(cmd, args, { timeoutMs: 20000 });
  if (r.code !== 0) {
    const msg = (r.stderr || r.stdout).trim().split('\n')[0];
    return { ok: false, detail: !msg || /ENOENT|not found/i.test(msg) ? 'not installed' : msg };
  }
  return { ok: true, detail: (r.stdout || r.stderr).trim().split('\n')[0] };
}

// ---------------------------------------------------------------- which accounts are signed in
let accountsCache = { at: 0, value: null };

/** Claude Code's login: email and plan, from `claude auth status`. */
async function claudeAccount() {
  const r = await run('claude', ['auth', 'status'], { timeoutMs: 20000 });
  try {
    const s = JSON.parse(r.stdout);
    if (!s.loggedIn) return { ok: false, email: null, detail: 'not signed in' };
    const plan = s.planTier || s.subscriptionType || '';
    return {
      ok: true,
      email: s.email || null,
      plan: plan ? plan[0].toUpperCase() + plan.slice(1) : null,
      method: s.authMethod === 'claude.ai' ? 'Claude subscription' : s.authMethod || null,
    };
  } catch {
    return { ok: false, email: null, detail: 'could not read Claude Code login' };
  }
}

/**
 * Google: the account the app bills through (application default credentials, used for Vertex),
 * and the gcloud CLI account, which can be a different one.
 */
async function googleAccount() {
  const [adc, cli] = await Promise.all([
    run('gcloud', ['auth', 'application-default', 'print-access-token'], { timeoutMs: 30000 }),
    run('gcloud', ['config', 'get-value', 'account'], { timeoutMs: 20000 }),
  ]);
  const cliEmail = cli.code === 0 ? cli.stdout.trim() || null : null;
  const token = adc.code === 0 ? adc.stdout.trim() : '';
  if (!token) return { ok: false, email: null, cliEmail, detail: 'not signed in' };
  let email = null;
  try {
    // Google's own endpoint; the token goes only to Google.
    const res = await fetch('https://oauth2.googleapis.com/tokeninfo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ access_token: token }),
      signal: AbortSignal.timeout(15000),
    });
    email = (await res.json()).email || null;
  } catch {
    // offline: still signed in, email unknown
  }
  return { ok: true, email, cliEmail };
}

export async function getAccounts({ fresh = false } = {}) {
  if (!fresh && accountsCache.value && Date.now() - accountsCache.at < 60000) return accountsCache.value;
  const [claude, google] = await Promise.all([claudeAccount(), googleAccount()]);
  accountsCache = { at: Date.now(), value: { claude, google } };
  return accountsCache.value;
}

export async function checkSystem() {
  const info = toolInfo();
  const [claude, python, ffmpeg, gcloud] = await Promise.all([
    version('claude', ['--version']),
    // Never run a stub python (it pops up a system install dialog on a fresh Mac).
    info.pythonUsable ? version(PYTHON, ['--version']) : { ok: false, detail: 'not installed' },
    version('ffmpeg', ['-version']),
    version('gcloud', ['--version']),
  ]);
  const accounts = await getAccounts({ fresh: true });
  const g = accounts.google;
  let googleAuth = { ok: false, detail: 'gcloud is not installed' };
  if (gcloud.ok) {
    googleAuth = g.ok
      ? { ok: true, detail: `signed in as ${g.email || 'unknown account'} (used for images, video and voice)` }
      : { ok: false, detail: 'not signed in' };
  }
  const c = accounts.claude;
  const claudeLogin = c.ok
    ? { ok: true, detail: `signed in as ${c.email || 'unknown'}${c.plan ? ` · ${c.plan} plan` : ''}${c.method ? ` · ${c.method}` : ''}` }
    : { ok: false, detail: c.detail };
  const s = getSettings();
  const from = (r, src) => (r.ok && src ? { ...r, detail: `${r.detail} · ${src}` } : r);
  return {
    info,
    accounts,
    claudeLogin,
    claude,
    python: from(python, info.pythonSource),
    ffmpeg: from(ffmpeg, info.ffmpegSource),
    gcloud: from(gcloud, info.gcloudSource === 'installed by the studio' ? info.gcloudSource : null),
    googleAuth,
    vertexProject: { ok: !!s.vertex_project, detail: s.vertex_project || 'not set' },
  };
}

let loginChild = null;
/**
 * Opens Google's sign-in page in the browser on this computer (the app runs locally).
 * A new click replaces an unfinished sign-in; an unfinished one gives up after 5 minutes.
 */
export function startGoogleLogin() {
  if (loginChild) loginChild.kill();
  const child = spawn('gcloud', ['auth', 'application-default', 'login'], { stdio: 'ignore' });
  loginChild = child;
  const timer = setTimeout(() => child.kill(), 5 * 60 * 1000);
  const done = () => {
    clearTimeout(timer);
    if (loginChild === child) loginChild = null;
  };
  child.on('close', done);
  child.on('error', done);
  return { started: true, detail: 'Google sign-in opened in your browser. Finish it there, then press Check again.' };
}

export async function listGoogleProjects() {
  const r = await run('gcloud', ['projects', 'list', '--format=json(projectId,name)'], { timeoutMs: 60000 });
  if (r.code !== 0) return { ok: false, detail: r.stderr.trim().split('\n').slice(-1)[0], projects: [] };
  try {
    return { ok: true, projects: JSON.parse(r.stdout) };
  } catch {
    return { ok: false, detail: 'could not read gcloud output', projects: [] };
  }
}

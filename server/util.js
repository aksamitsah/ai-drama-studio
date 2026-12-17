// Shared helpers: folders, JSON files, running commands.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import spawn from 'cross-spawn';

export const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA_DIR = process.env.DRAMA_STUDIO_DATA || path.join(APP_DIR, 'data');
export const PROJECTS_DIR = process.env.DRAMA_STUDIO_PROJECTS || path.join(APP_DIR, 'projects');
export const ENGINE = path.join(APP_DIR, 'engine', 'drama.py');
// Live binding: tools.js points it at the Python the studio installed, when there is no system one.
export let PYTHON = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
export function setPython(p) {
  PYTHON = p;
}

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(PROJECTS_DIR, { recursive: true });

export function readJson(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

/** Write JSON atomically (temp file + rename) so a crash never leaves half a file. */
export function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', { mode: 0o600 });
  fs.renameSync(tmp, file);
}

export function writeText(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, 'utf8');
}

export function readText(file, fallback = '') {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return fallback;
  }
}

/**
 * Run a command and collect its output. Never uses a shell, so arguments are not interpreted.
 * onLine gets each output line as it arrives. Returns { code, stdout, stderr }.
 */
export function run(cmd, args, { cwd, input, onLine, timeoutMs, signal, env } = {}) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(cmd, args, { cwd, stdio: ['pipe', 'pipe', 'pipe'], env: env || process.env });
    } catch (e) {
      resolve({ code: -1, stdout: '', stderr: String(e.message || e) });
      return;
    }
    let stdout = '';
    let stderr = '';
    let buf = '';
    const feed = (chunk, isErr) => {
      const s = chunk.toString('utf8');
      if (isErr) stderr += s;
      else stdout += s;
      if (!onLine) return;
      buf += s;
      const lines = buf.split(/\r?\n/);
      buf = lines.pop();
      for (const l of lines) if (l.trim()) onLine(l);
    };
    child.stdout.on('data', (c) => feed(c, false));
    child.stderr.on('data', (c) => feed(c, true));
    const timer = timeoutMs ? setTimeout(() => child.kill(), timeoutMs) : null;
    const onAbort = () => child.kill();
    signal?.addEventListener('abort', onAbort, { once: true });
    child.on('error', (e) => {
      stderr += String(e.message || e);
    });
    child.on('close', (code) => {
      if (timer) clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      if (onLine && buf.trim()) onLine(buf);
      resolve({ code: code ?? -1, stdout, stderr });
    });
    child.stdin.on('error', () => {});
    if (input != null) child.stdin.end(input);
    else child.stdin.end();
  });
}

/** Run async tasks with at most `limit` at once. */
export async function pool(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  async function lane() {
    while (next < items.length) {
      const i = next++;
      results[i] = await worker(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, lane));
  return results;
}

export const epName = (n) => `EP${String(n).padStart(2, '0')}`;

export function slugify(s) {
  const base = String(s || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return base || 'drama';
}

/**
 * Move a file or folder to the system Trash / Recycle Bin, so a delete can be undone.
 * If the system refuses, it is moved to the app's own data/trash folder instead. Returns where it went.
 * The path is passed as an argument, never inside a script, so no quoting can break out.
 */
export async function moveToTrash(p) {
  const tries = {
    darwin: () => run('osascript', ['-e', 'on run argv', '-e', 'tell application "Finder" to delete (POSIX file (item 1 of argv) as alias)', '-e', 'end run', p], { timeoutMs: 30000 }),
    win32: () => run('powershell', ['-NoProfile', '-NonInteractive', '-Command',
      'Add-Type -AssemblyName Microsoft.VisualBasic; $p = $args[0]; if (Test-Path -LiteralPath $p -PathType Container) { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($p, "OnlyErrorDialogs", "SendToRecycleBin") } else { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($p, "OnlyErrorDialogs", "SendToRecycleBin") }', p], { timeoutMs: 30000 }),
    linux: () => run('gio', ['trash', p], { timeoutMs: 30000 }),
  };
  const t = tries[process.platform];
  if (t) {
    const r = await t();
    if (r.code === 0 && !fs.existsSync(p)) return { where: process.platform === 'win32' ? 'Recycle Bin' : 'Trash' };
  }
  const dest = path.join(DATA_DIR, 'trash', `${new Date().toISOString().replace(/[:.]/g, '-')}_${path.basename(p)}`);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.renameSync(p, dest);
  return { where: path.relative(APP_DIR, dest).split(path.sep).join('/') };
}

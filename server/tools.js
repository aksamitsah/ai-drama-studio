// Finds and installs the outside tools the studio drives, without admin rights:
//  - ffmpeg / ffprobe: shipped with the app (npm ffmpeg-static / @ffprobe-installer); a system ffmpeg wins if present.
//  - Python 3: installed with uv (Astral's official Python manager) into the studio's own tools folder.
//  - Google Cloud CLI: Google's official archive, unpacked into the tools folder.
//  - Claude Code: Anthropic's official installer (to ~/.local/bin).
// Desktop apps do not get the shell's PATH, so common install folders are added to PATH here too.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import spawn from 'cross-spawn';
import { DATA_DIR, PYTHON, readJson, run, setPython, writeJson } from './util.js';

const require = createRequire(import.meta.url);
const WIN = process.platform === 'win32';
const MAC = process.platform === 'darwin';
const ARM = process.arch === 'arm64';
export const TOOLS_DIR = process.env.DRAMA_STUDIO_TOOLS || path.join(DATA_DIR, 'tools');
const STATE = path.join(TOOLS_DIR, 'tools.json');
const HOME = os.homedir();
const exe = (name) => (WIN ? `${name}.exe` : name);

const state = () => readJson(STATE, { installed: {} });
function saveState(patch) {
  fs.mkdirSync(TOOLS_DIR, { recursive: true });
  writeJson(STATE, { ...state(), ...patch });
}

/** Where the app-shipped ffmpeg / ffprobe live (none if the npm packages are missing). */
function bundledFfmpegDirs() {
  const dirs = [];
  try {
    const p = require('ffmpeg-static');
    if (p) dirs.push(path.dirname(p));
  } catch {}
  try {
    const p = require('@ffprobe-installer/ffprobe')?.path;
    if (p) dirs.push(path.dirname(p));
  } catch {}
  // In a packaged app with an asar archive, binaries sit in the unpacked folder next to it.
  return dirs.map((d) => d.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`)).filter((d) => fs.existsSync(d));
}

/** Look a command up on PATH; returns the full path or null. */
export function which(cmd) {
  const exts = WIN ? (process.env.PATHEXT || '.EXE;.CMD;.BAT').split(';').map((e) => e.toLowerCase()) : [''];
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (!dir) continue;
    for (const ext of exts) {
      const f = path.join(dir, cmd + ext);
      try {
        if (fs.statSync(f).isFile()) return f;
      } catch {}
    }
  }
  return null;
}

function addToPath(dirs, { front = true } = {}) {
  const have = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  const add = dirs.filter((d) => d && !have.includes(d) && fs.existsSync(d));
  if (!add.length) return;
  process.env.PATH = (front ? [...add, ...have] : [...have, ...add]).join(path.delimiter);
}

/** Make the studio's tools and the usual install folders reachable, and pick a Python. Call once at startup. */
export function initTools() {
  const local = process.env.LOCALAPPDATA || path.join(HOME, 'AppData', 'Local');
  addToPath([
    path.join(TOOLS_DIR, 'uv'),
    path.join(TOOLS_DIR, 'google-cloud-sdk', 'bin'),
    path.join(HOME, '.local', 'bin'), // Claude Code's installer
    ...(WIN
      ? [
        path.join(local, 'Google', 'Cloud SDK', 'google-cloud-sdk', 'bin'),
        path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Google', 'Cloud SDK', 'google-cloud-sdk', 'bin'),
        path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Google', 'Cloud SDK', 'google-cloud-sdk', 'bin'),
      ]
      : ['/opt/homebrew/bin', '/usr/local/bin', path.join(HOME, 'google-cloud-sdk', 'bin')]),
  ]);
  addToPath(bundledFfmpegDirs(), { front: false }); // a system ffmpeg comes first
  const py = state().python;
  if (!process.env.PYTHON && py && fs.existsSync(py) && !systemPythonUsable()) usePython(py);
}

function usePython(p) {
  setPython(p);
  addToPath([path.dirname(p)]);
  // gcloud on Mac/Linux needs a Python; give it ours when the system has none.
  if (!WIN && !process.env.CLOUDSDK_PYTHON) process.env.CLOUDSDK_PYTHON = p;
}

/**
 * On a Mac without the Command Line Tools, /usr/bin/python3 is only a stub that pops up an install dialog,
 * and on Windows "python" can be a Microsoft Store shortcut. Both count as "no Python".
 */
function systemPythonUsable() {
  const p = which(WIN ? 'python' : 'python3');
  if (!p) return false;
  if (WIN && /WindowsApps/i.test(p)) return false;
  if (MAC && p === '/usr/bin/python3') {
    return fs.existsSync('/Library/Developer/CommandLineTools/usr/bin/python3') || fs.existsSync('/Applications/Xcode.app');
  }
  return true;
}

/** Extra facts for the Tools list: where each tool comes from. */
export function toolInfo() {
  const s = state();
  const bundled = bundledFfmpegDirs();
  const ff = which('ffmpeg');
  const gc = which('gcloud');
  return {
    platform: process.platform,
    ffmpegSource: ff ? (bundled.some((d) => ff.startsWith(d)) ? 'built into the studio' : 'installed on this computer') : null,
    pythonSource: s.python && PYTHON === s.python ? 'installed by the studio' : null,
    pythonUsable: !!process.env.PYTHON || (s.python && PYTHON === s.python) || systemPythonUsable(),
    gcloudSource: gc ? (gc.startsWith(TOOLS_DIR) ? 'installed by the studio' : 'installed on this computer') : null,
    toolsDir: TOOLS_DIR,
  };
}

// ---------------------------------------------------------------- downloads
export async function download(url, dest, log) {
  log(`Downloading ${url}`);
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok || !res.body) throw new Error(`Download failed (${res.status}) from ${url}`);
  const total = Number(res.headers.get('content-length')) || 0;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const out = fs.createWriteStream(dest);
  let got = 0;
  let shown = 0;
  for await (const chunk of res.body) {
    got += chunk.length;
    if (!out.write(chunk)) await new Promise((r) => out.once('drain', r));
    if (got - shown > 20e6) {
      shown = got;
      log(`  ${(got / 1e6).toFixed(0)} MB${total ? ` of ${(total / 1e6).toFixed(0)} MB` : ''}`);
    }
  }
  await new Promise((r, j) => out.end((e) => (e ? j(e) : r())));
  log(`  done, ${(got / 1e6).toFixed(1)} MB`);
}

/** tar on macOS, Linux and Windows 10+ unpacks both .tar.gz and .zip. */
async function extract(file, dir) {
  fs.mkdirSync(dir, { recursive: true });
  const r = await run('tar', ['-xf', file, '-C', dir], { timeoutMs: 15 * 60e3 });
  if (r.code !== 0) throw new Error(`Could not unpack ${path.basename(file)}: ${r.stderr.trim().split('\n').pop()}`);
}

function findFile(dir, name) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isFile() && e.name === name) return p;
    if (e.isDirectory()) {
      const f = findFile(p, name);
      if (f) return f;
    }
  }
  return null;
}

async function runLogged(cmd, args, log, opts = {}) {
  log(`$ ${path.basename(cmd)} ${args.join(' ')}`);
  const r = await run(cmd, args, { timeoutMs: 20 * 60e3, onLine: (l) => log(`  ${l}`), ...opts });
  if (r.code !== 0) throw new Error(`${path.basename(cmd)} failed (exit ${r.code}): ${(r.stderr || r.stdout).trim().split('\n').pop()}`);
  return r;
}

// ---------------------------------------------------------------- installers
const UV_ASSET = {
  'darwin-arm64': 'uv-aarch64-apple-darwin.tar.gz',
  'darwin-x64': 'uv-x86_64-apple-darwin.tar.gz',
  'win32-x64': 'uv-x86_64-pc-windows-msvc.zip',
  'win32-arm64': 'uv-aarch64-pc-windows-msvc.zip',
  'linux-x64': 'uv-x86_64-unknown-linux-gnu.tar.gz',
  'linux-arm64': 'uv-aarch64-unknown-linux-gnu.tar.gz',
};

async function installPython(log) {
  const asset = UV_ASSET[`${process.platform}-${process.arch}`];
  if (!asset) throw new Error(`No automatic Python install for ${process.platform} ${process.arch}. Install Python 3 from python.org.`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-uv-'));
  try {
    const file = path.join(tmp, asset);
    await download(`https://github.com/astral-sh/uv/releases/latest/download/${asset}`, file, log);
    await extract(file, tmp);
    const uvBin = findFile(tmp, exe('uv'));
    if (!uvBin) throw new Error('uv was not found in the download.');
    const uvDir = path.join(TOOLS_DIR, 'uv');
    fs.mkdirSync(uvDir, { recursive: true });
    const uv = path.join(uvDir, exe('uv'));
    fs.copyFileSync(uvBin, uv);
    if (!WIN) fs.chmodSync(uv, 0o755);
    const env = {
      ...process.env,
      UV_PYTHON_INSTALL_DIR: path.join(TOOLS_DIR, 'python'),
      UV_CACHE_DIR: path.join(TOOLS_DIR, 'uv-cache'),
      UV_PYTHON_PREFERENCE: 'only-managed',
      UV_NO_MODIFY_PATH: '1',
    };
    await runLogged(uv, ['python', 'install', '3.12'], log, { env });
    const found = await run(uv, ['python', 'find', '3.12'], { env, timeoutMs: 60e3 });
    const py = found.stdout.trim().split('\n').pop();
    if (found.code !== 0 || !py || !fs.existsSync(py)) throw new Error('Python was installed but could not be found.');
    saveState({ python: py, installed: { ...state().installed, python: new Date().toISOString() } });
    usePython(py);
    log(`Python ready: ${py}`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

function gcloudAsset() {
  if (WIN) return 'google-cloud-cli-windows-x86_64-bundled-python.zip'; // brings its own Python
  if (MAC) return ARM ? 'google-cloud-cli-darwin-arm.tar.gz' : 'google-cloud-cli-darwin-x86_64.tar.gz';
  return ARM ? 'google-cloud-cli-linux-arm.tar.gz' : 'google-cloud-cli-linux-x86_64.tar.gz';
}

async function installGcloud(log) {
  if (!WIN && !toolInfo().pythonUsable) {
    log('The Google Cloud CLI needs Python. Installing Python first…');
    await installPython(log);
  }
  const asset = gcloudAsset();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-gcloud-'));
  try {
    const file = path.join(tmp, asset);
    await download(`https://dl.google.com/dl/cloudsdk/channels/rapid/downloads/${asset}`, file, log);
    const target = path.join(TOOLS_DIR, 'google-cloud-sdk');
    fs.rmSync(target, { recursive: true, force: true }); // only ever the studio's own copy
    log('Unpacking…');
    await extract(file, TOOLS_DIR);
    const bin = path.join(target, 'bin', WIN ? 'gcloud.cmd' : 'gcloud');
    if (!fs.existsSync(bin)) throw new Error('gcloud was not found after unpacking.');
    addToPath([path.dirname(bin)]);
    // Quiet: no usage-statistics prompt, no update nags.
    await run(bin, ['config', 'set', 'core/disable_usage_reporting', 'true'], { timeoutMs: 120e3 });
    await run(bin, ['config', 'set', 'component_manager/disable_update_check', 'true'], { timeoutMs: 120e3 });
    await runLogged(bin, ['--version'], log);
    saveState({ installed: { ...state().installed, gcloud: new Date().toISOString() } });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

async function installClaude(log) {
  if (WIN) {
    await runLogged('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', 'irm https://claude.ai/install.ps1 | iex'], log);
  } else {
    await runLogged('bash', ['-c', 'curl -fsSL https://claude.ai/install.sh | bash'], log);
  }
  addToPath([path.join(HOME, '.local', 'bin')]);
  const p = which('claude');
  if (!p) throw new Error('Claude Code was installed but is not on PATH yet. Restart the studio.');
  await runLogged(p, ['--version'], log);
  saveState({ installed: { ...state().installed, claude: new Date().toISOString() } });
}

export const INSTALLERS = { python: installPython, gcloud: installGcloud, claude: installClaude };

/** Claude's sign-in is interactive, so it opens in a terminal window. */
export function openClaudeLogin() {
  const claude = which('claude');
  if (!claude) return { started: false, detail: 'Install Claude Code first.' };
  try {
    if (MAC) {
      const script = `'${claude.replace(/'/g, "'\\''")}' auth login`.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
      spawn('osascript', ['-e', `tell application "Terminal" to do script "${script}"`, '-e', 'tell application "Terminal" to activate'], { stdio: 'ignore', detached: true }).unref();
    } else if (WIN) {
      spawn('cmd.exe', ['/c', 'start', '"Claude sign-in"', 'cmd.exe', '/k', `""${claude}" auth login"`], { stdio: 'ignore', detached: true, windowsVerbatimArguments: true }).unref();
    } else {
      spawn('x-terminal-emulator', ['-e', claude, 'auth', 'login'], { stdio: 'ignore', detached: true }).unref();
    }
  } catch (e) {
    return { started: false, detail: `Could not open a terminal: ${e.message}. Run "claude auth login" yourself.` };
  }
  return { started: true, detail: 'A terminal window opened for the Claude sign-in. Finish it in your browser, then press Check again.' };
}

/** Turn on Vertex AI for the project (needs the Google sign-in; billing must already be on). */
export async function enableVertex(project, log) {
  if (!/^[a-z][a-z0-9-]{4,61}[a-z0-9]$/.test(project || '')) throw new Error('Set a valid Google Cloud project first.');
  const on = await run('gcloud', ['services', 'list', '--enabled', '--project', project, '--filter=config.name=aiplatform.googleapis.com', '--format=value(config.name)'], { timeoutMs: 120e3 });
  if (on.code === 0 && on.stdout.includes('aiplatform')) {
    log(`Vertex AI is already on for ${project}.`);
    return;
  }
  await runLogged('gcloud', ['services', 'enable', 'aiplatform.googleapis.com', '--project', project], log);
  log(`Vertex AI is on for ${project}.`);
}

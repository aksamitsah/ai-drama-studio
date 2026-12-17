// Drama packages: a whole project in one .zip (scripts, characters, pictures, clips, voices, finished and exported
// videos) to back up, move to another computer, share, or install as a sample.
// - Export streams the zip straight to the browser (no copy on disk). Private bits never go in: the Google Cloud
//   project id is blanked, run logs are left out; a "clean copy" also drops the idea chat and money spent.
// - Import checks every path in the zip first, unpacks into a hidden folder, then makes it a new project.
// tar (bsdtar) ships with macOS and Windows 10/11 and reads and writes .zip.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import spawn from 'cross-spawn';
import { PROJECTS_DIR, APP_DIR, DATA_DIR, readJson, run, slugify, writeJson } from './util.js';
import { files, loadStudio, refreshConfig, saveStudio, syncEngine } from './projects.js';
import { getSettings } from './system.js';
import { download } from './tools.js';

const FORMAT = 1;
const appVersion = () => readJson(path.join(APP_DIR, 'package.json'), {}).version || '0';

// Downloadable samples. The zip is a "clean copy" export attached to a GitHub release.
export const SAMPLES = [
  {
    id: 'rhino-boy-of-chitwan',
    title: 'The Rhino Boy of Chitwan',
    blurb: 'A 19-year-old villager hides an orphaned rhino calf from poachers and the headman who framed his father. 3 finished episodes in English (spoken) and Nepali (dubbed), with every script, character, frame and clip.',
    episodes: 3,
    languages: 'English, Nepali',
    poster: '/samples/rhino-boy-of-chitwan.jpg',
    url: 'https://github.com/aksamitsah/ai-drama-studio/releases/download/sample-rhino-boy/rhino-boy-of-chitwan.drama.zip',
    size_mb: 388,
  },
];

// ---------------------------------------------------------------- sizes for the export form
function du(p) {
  let st;
  try {
    st = fs.lstatSync(p);
  } catch {
    return 0;
  }
  if (st.isFile()) return st.size;
  if (!st.isDirectory()) return 0;
  let total = 0;
  for (const e of fs.readdirSync(p)) total += du(path.join(p, e));
  return total;
}
const workDirs = (d) => {
  const eps = path.join(d, 'episodes');
  if (!fs.existsSync(eps)) return [];
  return fs.readdirSync(eps).map((e) => path.join(eps, e, 'build')).filter((p) => fs.existsSync(p));
};
const mb = (b) => Math.round(b / 1e5) / 10;

export function packageInfo(d) {
  const total = du(d);
  const logs = du(path.join(d, 'logs'));
  return {
    total_mb: mb(total - logs),
    exports_mb: mb(du(path.join(d, 'exports'))),
    work_mb: mb(workDirs(d).reduce((a, p) => a + du(p), 0)),
    chat: fs.existsSync(path.join(d, 'idea_chat.json')),
  };
}

// ---------------------------------------------------------------- export
/** Start streaming a zip of the project. opts: {exports, work, clean}. Returns {stream, filename, stop, error}. */
export function exportStream(d, { exports = true, work = false, clean = false, sample = null } = {}) {
  const st = loadStudio(d);
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'drama-pack-'));
  const cfg = readJson(files(d).config, {});
  writeJson(path.join(stage, 'config.json'), { ...cfg, vertex_project: 'YOUR_PROJECT_ID' });
  const studio = { ...st };
  if (clean) studio.spent_usd = 0;
  if (sample) studio.sample = sample;
  writeJson(path.join(stage, 'studio.json'), studio);
  writeJson(path.join(stage, 'drama-package.json'), {
    format: FORMAT,
    app: 'AI Drama Studio',
    app_version: appVersion(),
    title: st.title,
    sample: sample || st.sample || null,
    exported: new Date().toISOString(),
    episodes: st.options?.episode_count,
    languages: st.options?.languages,
    contents: { exported_videos: !!exports, work_files: !!work, clean: !!clean },
  });

  const skip = new Set(['logs', 'config.json', 'studio.json', 'drama-package.json', 'Thumbs.db']);
  if (!exports) skip.add('exports');
  if (clean) skip.add('idea_chat.json');
  const entries = fs.readdirSync(d).filter((e) => !skip.has(e) && !e.startsWith('.') && !(clean && e.startsWith('_old')));
  const args = ['--format', 'zip', '--options', 'zip:compression=store', '-cf', '-',
    '--exclude', '.DS_Store', '--exclude', 'Thumbs.db', '--exclude', '*.part',
    ...(work ? [] : ['--exclude', 'episodes/*/build']),
    '-C', d, ...entries,
    '-C', stage, 'config.json', 'studio.json', 'drama-package.json'];
  const child = spawn('tar', args, { stdio: ['ignore', 'pipe', 'pipe'] });
  let err = '';
  child.stderr.on('data', (c) => (err += c));
  const cleanup = () => fs.rmSync(stage, { recursive: true, force: true });
  child.on('close', cleanup);
  child.on('error', cleanup);
  const date = new Date().toISOString().slice(0, 10);
  return {
    stream: child.stdout,
    filename: `${st.id}${clean ? '' : `_${date}`}.drama.zip`,
    stop: () => child.kill(),
    error: () => err,
  };
}

// ---------------------------------------------------------------- import
const badPath = (n) => n.startsWith('/') || n.startsWith('\\') || /^[A-Za-z]:/.test(n) || n.split(/[\\/]/).includes('..');

/** Make a project from a .drama.zip on disk. Returns { id, title }. The zip is left for the caller to remove. */
export async function importPackage(zip, log = () => {}) {
  log('Checking the file…');
  const list = await run('tar', ['-tf', zip], { timeoutMs: 5 * 60e3 });
  if (list.code !== 0) throw new Error('This is not a drama package (the .zip could not be read).');
  const names = list.stdout.split(/\r?\n/).map((n) => n.replace(/^\.\//, '')).filter(Boolean);
  const unsafe = names.find(badPath);
  if (unsafe) throw new Error(`Refusing this file: it has an unsafe path inside (${unsafe}).`);
  if (!names.includes('drama-package.json') || !names.includes('studio.json')) {
    throw new Error('This .zip is not a drama package (no drama-package.json). Export one from AI Drama Studio.');
  }
  fs.mkdirSync(PROJECTS_DIR, { recursive: true });
  const tmp = path.join(PROJECTS_DIR, `.import-${crypto.randomBytes(4).toString('hex')}`);
  fs.mkdirSync(tmp);
  try {
    log(`Unpacking ${names.length} files…`);
    const x = await run('tar', ['-xf', zip, '-C', tmp], { timeoutMs: 30 * 60e3 });
    if (x.code !== 0) throw new Error(`Could not unpack: ${x.stderr.trim().split('\n').pop()}`);
    const manifest = readJson(path.join(tmp, 'drama-package.json'), {});
    if (!manifest.format || manifest.format > FORMAT) {
      throw new Error('This package was made by a newer AI Drama Studio. Update the app, then import it again.');
    }
    const st = readJson(path.join(tmp, 'studio.json'), null);
    if (!st?.options || !st.title) throw new Error('The package has no valid project settings (studio.json).');
    let id = slugify(st.title) || 'drama';
    if (fs.existsSync(path.join(PROJECTS_DIR, id))) {
      let k = 2;
      while (fs.existsSync(path.join(PROJECTS_DIR, `${id}-${k}`))) k++;
      id = `${id}-${k}`;
    }
    const d = path.join(PROJECTS_DIR, id);
    fs.renameSync(tmp, d);
    saveStudio(d, { ...st, id, sample: manifest.sample || st.sample || null, imported: new Date().toISOString(), updated: new Date().toISOString() });
    fs.rmSync(path.join(d, 'drama-package.json'), { force: true });
    refreshConfig(d, getSettings().vertex_project || 'YOUR_PROJECT_ID');
    syncEngine(d);
    log(`Imported "${st.title}" as ${id}.`);
    return { id, title: st.title };
  } catch (e) {
    fs.rmSync(tmp, { recursive: true, force: true }); // only our own hidden temp folder
    throw e;
  }
}

/** Save an uploaded body stream to a temp file, then import it. */
export async function importUpload(stream) {
  const dir = path.join(DATA_DIR, 'tmp');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `upload-${crypto.randomBytes(4).toString('hex')}.zip`);
  try {
    await new Promise((resolve, reject) => {
      const out = fs.createWriteStream(file);
      stream.on('error', reject);
      out.on('error', reject);
      out.on('finish', resolve);
      stream.pipe(out);
    });
    return await importPackage(file);
  } finally {
    fs.rmSync(file, { force: true });
  }
}

// ---------------------------------------------------------------- samples
const installedSample = (id) => {
  if (!fs.existsSync(PROJECTS_DIR)) return null;
  for (const p of fs.readdirSync(PROJECTS_DIR)) {
    if (p.startsWith('.')) continue;
    const st = readJson(path.join(PROJECTS_DIR, p, 'studio.json'), null);
    if (st?.sample === id) return p;
  }
  return null;
};

export const listSamples = () => SAMPLES.map(({ url, ...s }) => ({ ...s, installed: installedSample(s.id) }));

export async function installSample(id, job) {
  const s = SAMPLES.find((x) => x.id === id);
  if (!s) throw new Error('No such sample.');
  const dir = path.join(DATA_DIR, 'tmp');
  const file = path.join(dir, `sample-${id}-${crypto.randomBytes(3).toString('hex')}.zip`);
  try {
    job.progress(0, 2);
    await download(s.url, file, (l) => job.log(l));
    job.progress(1, 2);
    const r = await importPackage(file, (l) => job.log(l));
    job.progress(2, 2);
    job.log(`Ready: "${r.title}" is in Your dramas.`);
    return r;
  } finally {
    fs.rmSync(file, { force: true });
  }
}

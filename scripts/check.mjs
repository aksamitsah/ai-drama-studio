#!/usr/bin/env node
// `npm run check`: the same checks GitHub runs on every pull request.
//  1. syntax of every JavaScript file      2. the Python engine compiles
//  3. no private data or secrets in git     4. the tests (node --test)
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const failures = [];
const step = (name) => console.log(`\n▸ ${name}`);
const fail = (msg) => {
  failures.push(msg);
  console.log(`  ✗ ${msg}`);
};
const run = (cmd, args, opts = {}) => spawnSync(cmd, args, { cwd: ROOT, encoding: 'utf8', ...opts });

const tracked = run('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard']).stdout?.split('\0').filter(Boolean) || [];
if (!tracked.length) fail('git ls-files returned nothing: run this inside the git checkout.');

// 1. Syntax --------------------------------------------------------------------------------------
step('JavaScript syntax');
const js = tracked.filter((f) => /\.(m|c)?js$/.test(f) && fs.existsSync(path.join(ROOT, f)));
for (const f of js) {
  const r = run(process.execPath, ['--check', f]);
  if (r.status !== 0) fail(`${f}: ${(r.stderr || '').trim().split('\n').slice(0, 4).join(' ')}`);
}
console.log(`  ${js.length} files`);

// 2. Python engine ---------------------------------------------------------------------------------
step('Python engine compiles');
const py = [process.env.PYTHON, 'python3', 'python'].filter(Boolean).find((p) => run(p, ['--version']).status === 0);
if (!py) {
  if (process.env.CI) fail('No Python found.');
  else console.log('  skipped: no Python on this computer (GitHub checks it)');
} else {
  const r = run(py, ['-c', 'import ast,sys; ast.parse(open(sys.argv[1], encoding="utf-8").read(), sys.argv[1])', 'engine/drama.py']);
  if (r.status !== 0) fail(`engine/drama.py: ${(r.stderr || '').trim().split('\n').pop()}`);
  else console.log('  engine/drama.py ok');
}

// 3. Private data and secrets ----------------------------------------------------------------------
step('No private data or secrets in git');
const PRIVATE_PATHS = [/^data\//, /^projects\//, /^dist\//, /(^|\/)\.env(\.|$)/, /\.pem$/, /service-account.*\.json$/, /credentials.*\.json$/, /settings\.local\.json$/];
for (const f of tracked) if (PRIVATE_PATHS.some((re) => re.test(f))) fail(`${f} must not be committed (private or generated).`);

const SECRETS = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'a private key'],
  [/\b(gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})/, 'a GitHub token'],
  [/\bAIza[0-9A-Za-z_-]{35}\b/, 'a Google API key'],
  [/\bya29\.[0-9A-Za-z_-]{20,}/, 'a Google access token'],
  [/\bsk-ant-[A-Za-z0-9_-]{20,}/, 'an Anthropic API key'],
  [/\bsk-[A-Za-z0-9]{32,}\b/, 'an API key'],
  [/"private_key_id"\s*:/, 'a service-account key'],
  [/\bxox[baprs]-[0-9A-Za-z-]{10,}/, 'a Slack token'],
];
// Emails are private too, except obvious examples and GitHub's no-reply addresses.
const EMAIL = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const OK_EMAIL = /@(example\.(com|org|net)|users\.noreply\.github\.com|noreply\.github\.com)$|^git@github\.com$/i;
const SKIP_SCAN = /(^|\/)package-lock\.json$|^scripts\/check\.mjs$|\.(png|jpe?g|gif|webp|ico|icns|woff2?|ttf|mp4|mp3|wav|zip|gz)$/i;
let scanned = 0;
for (const f of tracked) {
  if (SKIP_SCAN.test(f) || !fs.existsSync(path.join(ROOT, f))) continue;
  const text = fs.readFileSync(path.join(ROOT, f), 'utf8');
  if (text.includes('\0')) continue; // binary
  scanned++;
  for (const [re, what] of SECRETS) if (re.test(text)) fail(`${f} looks like it contains ${what}.`);
  for (const m of text.match(EMAIL) || []) if (!OK_EMAIL.test(m)) fail(`${f} contains an email address (${m.replace(/^(.).*@/, '$1…@')}).`);
}
console.log(`  ${tracked.length} files checked, ${scanned} scanned for secrets`);

// 4. Tests -----------------------------------------------------------------------------------------
step('Tests');
const t = run(process.execPath, ['--test', '--test-reporter=spec', 'test/*.test.js'], { stdio: 'inherit' });
if (t.status !== 0) fail('tests failed (see above)');

console.log(failures.length ? `\n✗ ${failures.length} problem${failures.length > 1 ? 's' : ''}` : '\n✓ all checks passed');
process.exit(failures.length ? 1 : 0);

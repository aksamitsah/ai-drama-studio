// Usage tracking: Claude plan limits (reported by Claude Code on every call) and the app's own
// record of Claude tokens and Google spend. Google has no live balance API, so Google money here is
// the app's estimate from config prices; real charges are on Google's billing page (linked in the UI).
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, readJson, run, writeJson } from './util.js';

const FILE = path.join(DATA_DIR, 'usage.json');
const RUNS = path.join(DATA_DIR, 'runs.jsonl'); // one line per finished job, with its usage

const empty = () => ({
  claude: {
    limits: null, // { five_hour: {utilization, resetsAt, status}, seven_day: {...}, status, at }
    calls: 0,
    input_tokens: 0,
    output_tokens: 0,
    api_equivalent_usd: 0, // what the same tokens would cost on the API; your plan covers it
  },
  google: { estimated_usd: 0, by_day: {} },
});

const saved = readJson(FILE, {});
let state = { claude: { ...empty().claude, ...saved.claude }, google: { ...empty().google, ...saved.google } };
const save = () => writeJson(FILE, state);
const round = (n, d = 4) => Math.round(n * 10 ** d) / 10 ** d;

/** From a Claude Code `rate_limit_event`: plan utilization per window (0..1) and reset times. */
export function setClaudeLimits(info) {
  if (!info) return;
  const w = info.unifiedWindows || {};
  const pick = (x) => (x ? { utilization: Number(x.utilization), resetsAt: x.resetsAt ? x.resetsAt * 1000 : null, status: x.status } : null);
  state.claude.limits = {
    five_hour: pick(w.five_hour),
    seven_day: pick(w.seven_day),
    status: info.status || null,
    at: Date.now(),
  };
  save();
}

/** From a Claude Code `result` message: tokens and API-equivalent cost of one call. */
export function addClaudeCall(result) {
  const u = result?.usage || {};
  const input = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0);
  const call = { input_tokens: input, output_tokens: u.output_tokens || 0, api_equivalent_usd: Number(result?.total_cost_usd || 0) };
  state.claude.calls += 1;
  state.claude.input_tokens += call.input_tokens;
  state.claude.output_tokens += call.output_tokens;
  state.claude.api_equivalent_usd = round(state.claude.api_equivalent_usd + call.api_equivalent_usd);
  save();
  return call;
}

export function addGoogleSpend(usd) {
  const day = new Date().toISOString().slice(0, 10);
  state.google.estimated_usd = round(state.google.estimated_usd + usd);
  state.google.by_day[day] = round((state.google.by_day[day] || 0) + usd);
  save();
}

export const claudeLimits = () => state.claude.limits;

export function getUsage() {
  const day = new Date().toISOString().slice(0, 10);
  return { ...state, google: { ...state.google, today_usd: state.google.by_day[day] || 0 } };
}

let billingCache = { at: 0, project: null, value: null };
/** Billing account linked to the Google Cloud project (no balance: Google offers no API for that). */
export async function googleBilling(project) {
  if (!project) return null;
  if (billingCache.project === project && Date.now() - billingCache.at < 5 * 60e3) return billingCache.value;
  const r = await run('gcloud', ['billing', 'projects', 'describe', project, '--format=json'], { timeoutMs: 30000 });
  let value;
  try {
    const b = JSON.parse(r.stdout);
    const id = String(b.billingAccountName || '').split('/')[1] || null;
    value = {
      enabled: !!b.billingEnabled,
      account: id,
      reportsUrl: id ? `https://console.cloud.google.com/billing/${id}/reports?project=${encodeURIComponent(project)}` : null,
      creditsUrl: id ? `https://console.cloud.google.com/billing/${id}/credits` : null,
    };
  } catch {
    value = { enabled: null, account: null, error: (r.stderr || '').trim().split('\n').slice(-1)[0] || 'unknown' };
  }
  billingCache = { at: Date.now(), project, value };
  return value;
}

/** Keep a summary of every finished job (survives restarts). */
export function recordRun(job) {
  const { id, projectId, type, title, status, started, ended, error, usage } = job;
  fs.appendFileSync(RUNS, JSON.stringify({ id, projectId, type, title, status, started, ended, error, usage }) + '\n');
}

export function recentRuns(limit = 30, projectId = null) {
  let lines;
  try {
    lines = fs.readFileSync(RUNS, 'utf8').trim().split('\n');
  } catch {
    return [];
  }
  const out = [];
  for (let i = lines.length - 1; i >= 0 && out.length < limit; i--) {
    try {
      const r = JSON.parse(lines[i]);
      if (!projectId || r.projectId === projectId) out.push(r);
    } catch {
      // skip a damaged line
    }
  }
  return out;
}

// Background jobs (writing with Claude, generating with Google) with live progress for the dashboard.
import { EventEmitter } from 'node:events';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { loadStudio } from './projects.js';
import { addGoogleSpend, claudeLimits, recordRun } from './usage.js';

export const events = new EventEmitter();
events.setMaxListeners(100);
const jobs = new Map();
const MAX_LOG = 400;

function publicJob(j) {
  const { controller, logFile, ...rest } = j;
  return { ...rest, log: j.log.slice(-60) };
}

/**
 * Start a job. fn(job) does the work; job has log(line), progress(done, total), signal.
 * One job of each `lockKey` (e.g. "gen:<project>") runs at a time.
 */
export function startJob({ projectId, projectDir, type, title, lockKey, fn }) {
  if (lockKey) {
    for (const j of jobs.values()) {
      if (j.lockKey === lockKey && (j.status === 'running' || j.status === 'queued')) {
        throw new Error(`"${j.title}" is still running for this project. Wait for it or stop it first.`);
      }
    }
  }
  const id = crypto.randomBytes(6).toString('hex');
  const controller = new AbortController();
  const logFile = projectDir ? path.join(projectDir, 'logs', `${new Date().toISOString().slice(0, 10)}-${id}.log`) : null;
  if (logFile) fs.mkdirSync(path.dirname(logFile), { recursive: true });
  const spent = () => (projectDir ? loadStudio(projectDir)?.spent_usd ?? 0 : null);
  const job = {
    id, projectId, type, title, lockKey,
    // Usage of this run: Claude plan before/after and tokens; Google spend before/after (app estimate).
    usage: {
      claude: { before: claudeLimits(), after: null, calls: 0, input_tokens: 0, output_tokens: 0, api_equivalent_usd: 0 },
      google: { usd: 0, spent_before: spent(), spent_after: null, budget: projectDir ? loadStudio(projectDir)?.budget_usd ?? null : null },
    },
    status: 'running',
    done: 0, total: 0,
    log: [],
    steps: {}, // file key -> { status: making|done|failed|skipped, reason }
    error: null,
    started: new Date().toISOString(),
    ended: null,
    controller, logFile,
  };
  jobs.set(id, job);
  const emit = () => events.emit('job', publicJob(job));
  const api = {
    signal: controller.signal,
    log(line) {
      const l = String(line);
      job.log.push(l);
      if (job.log.length > MAX_LOG) job.log.splice(0, job.log.length - MAX_LOG);
      if (logFile) fs.appendFile(logFile, l + '\n', () => {});
      events.emit('log', { id, line: l });
    },
    claudeUsage(u) {
      const c = job.usage.claude;
      // No recent reading when the run started: use what Claude Code reported on this run's first call.
      if (c.calls === 0 && (!c.before || Date.now() - c.before.at > 10 * 60e3)) c.before = claudeLimits();
      c.calls += 1;
      c.input_tokens += u.input_tokens;
      c.output_tokens += u.output_tokens;
      c.api_equivalent_usd = Math.round((c.api_equivalent_usd + u.api_equivalent_usd) * 1e4) / 1e4;
      c.after = claudeLimits();
      emit();
    },
    googleSpend(usd) {
      addGoogleSpend(usd);
      const g = job.usage.google;
      g.usd = Math.round((g.usd + usd) * 1e4) / 1e4;
      g.spent_after = spent();
      emit();
    },
    step(key, status, reason) {
      job.steps[key] = reason ? { status, reason } : { status };
    },
    progress(done, total) {
      job.done = done;
      if (total != null) job.total = total;
      emit();
    },
  };
  emit();
  Promise.resolve()
    .then(() => fn(api))
    .then(() => {
      job.status = controller.signal.aborted ? 'stopped' : 'done';
    })
    .catch((e) => {
      job.status = controller.signal.aborted ? 'stopped' : 'failed';
      job.error = String(e?.message || e);
      api.log(`ERROR: ${job.error}`);
    })
    .finally(() => {
      job.ended = new Date().toISOString();
      job.usage.claude.after = claudeLimits();
      job.usage.google.spent_after = spent();
      try {
        recordRun(job);
      } catch {
        // the run summary is a convenience; never fail the job over it
      }
      emit();
      events.emit('finished', publicJob(job));
    });
  return publicJob(job);
}

export function listJobs(projectId) {
  return [...jobs.values()]
    .filter((j) => !projectId || j.projectId === projectId)
    .sort((a, b) => b.started.localeCompare(a.started))
    .slice(0, 50)
    .map(publicJob);
}

export function getJob(id) {
  const j = jobs.get(id);
  return j ? { ...publicJob(j), log: j.log } : null;
}

export function stopJob(id) {
  const j = jobs.get(id);
  if (!j || j.status !== 'running') return false;
  j.controller.abort();
  return true;
}

export const isBusy = (lockKey) =>
  [...jobs.values()].some((j) => j.lockKey === lockKey && j.status === 'running');

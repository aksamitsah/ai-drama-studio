// Talks to Claude through the Claude Code CLI (`claude -p`), so it runs on the user's own Claude plan.
// Later an Anthropic API key or Vertex can be added here as other providers behind the same function.
import { run } from './util.js';
import { addClaudeCall, setClaudeLimits } from './usage.js';

// Keep each call small: no tools, no MCP servers, no skills, no user settings or plugins,
// and our own system prompt instead of Claude Code's (a plain call otherwise loads ~150k tokens).
// stream-json (with --verbose) also reports the plan's usage limits on every call.
const LEAN = [
  '-p',
  '--output-format', 'stream-json',
  '--verbose',
  '--tools', '',
  '--strict-mcp-config',
  '--disable-slash-commands',
  '--setting-sources', '',
  '--no-session-persistence',
];

export class ClaudeError extends Error {}

/** Parse Claude Code's stream-json lines; record plan limits and tokens. Returns the result message. */
function readStream(stdout) {
  let result = null;
  for (const line of stdout.split('\n')) {
    if (!line.trim().startsWith('{')) continue;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      continue;
    }
    if (msg.type === 'rate_limit_event') setClaudeLimits(msg.rate_limit_info);
    if (msg.type === 'result') result = msg;
  }
  return result;
}

async function call({ system, prompt, schema, model, signal, timeoutMs }) {
  const args = [...LEAN, '--system-prompt', system];
  if (model) args.push('--model', model);
  if (schema) args.push('--json-schema', JSON.stringify(schema));
  const r = await run('claude', args, { input: prompt, signal, timeoutMs });
  if (signal?.aborted) throw new ClaudeError('Stopped.');
  const out = readStream(r.stdout);
  if (!out) {
    const msg = (r.stderr || r.stdout || '').trim().split('\n').slice(-3).join(' ');
    if (r.code === -1 || /ENOENT|not found/i.test(msg)) {
      throw new ClaudeError('Claude Code is not installed or not on PATH. Install it, then run `claude` once in a terminal to sign in.');
    }
    throw new ClaudeError(`Claude Code failed: ${msg || `exit code ${r.code}`}`);
  }
  const usage = addClaudeCall(out);
  if (out.is_error) {
    const msg = String(out.result || out.subtype || 'unknown error');
    if (/log ?in|login/i.test(msg)) {
      throw new ClaudeError('Claude Code is not signed in. Open a terminal, run `claude`, and sign in with your Claude account.');
    }
    if (/limit/i.test(msg)) throw new ClaudeError(`Your Claude plan limit was reached: ${msg}. Try again after it resets.`);
    throw new ClaudeError(`Claude: ${msg}`);
  }
  return { out, usage };
}

/**
 * Ask Claude for JSON that matches `schema`. The prompt goes in on stdin (no length limit on Windows).
 * onUsage({input_tokens, output_tokens, api_equivalent_usd}) is called for the call. Returns the parsed object.
 */
export async function askClaude({ system, prompt, schema, model, signal, onUsage, timeoutMs = 15 * 60 * 1000 }) {
  const { out, usage } = await call({ system, prompt, schema, model, signal, timeoutMs });
  onUsage?.(usage);
  if (out.structured_output) return out.structured_output;
  // Fallback: parse JSON from the text answer.
  const text = String(out.result || '').replace(/^```(?:json)?\s*|\s*```$/g, '');
  try {
    return JSON.parse(text);
  } catch {
    throw new ClaudeError('Claude did not return valid JSON. Try again.');
  }
}

/** A tiny call (Haiku, a few hundred tokens) just to read the plan's current usage. */
export async function refreshClaudeLimits() {
  await call({ system: 'Reply with OK.', prompt: 'OK', model: 'haiku', timeoutMs: 120000 });
}

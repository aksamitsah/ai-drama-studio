// AI Drama Studio dashboard: plain JavaScript, no build step.
const $app = document.getElementById('app');
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
const money = (n) => `$${Number(n || 0).toFixed(2)}`;
const ep2 = (n) => `EP${String(n).padStart(2, '0')}`;
// Drawn icons (24px grid, 1.75 stroke). ic('name') returns inline SVG.
const ICON_PATHS = {
  play: '<path d="M8 5.5v13l10.5-6.5z" fill="currentColor" stroke="none"/>',
  volume: '<path d="M11 5 6.5 9H3v6h3.5L11 19z"/><path d="M15.5 8.8a4.5 4.5 0 0 1 0 6.4"/><path d="M18.5 6a8.5 8.5 0 0 1 0 12"/>',
  folder: '<path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H9l2 2.5h7.5A2.5 2.5 0 0 1 21 10v7.5a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z"/>',
  pencil: '<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
  trash: '<path d="M4 7h16"/><path d="M9.5 7V4.5h5V7"/><path d="m6 7 1 12.2A2 2 0 0 0 9 21h6a2 2 0 0 0 2-1.8L18 7"/><path d="M10 11v6M14 11v6"/>',
  history: '<path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1L3.5 8.5"/><path d="M3.5 4v4.5H8"/><path d="M12 7.5V12l3 2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  chat: '<path d="M20.5 12a8.5 8.5 0 0 1-12.4 7.5L3.5 20.5l1-4.4A8.5 8.5 0 1 1 20.5 12z"/>',
  alert: '<path d="M10.3 4.2 2.6 17.5A2 2 0 0 0 4.3 20.5h15.4a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0z"/><path d="M12 9.5v4"/><path d="M12 17h.01"/>',
  external: '<path d="M14 4h6v6"/><path d="M20 4 11 13"/><path d="M18 14.5V19a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h4.5"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  x: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  skip: '<path d="M4 12h12"/><path d="m11.5 7 5 5-5 5"/><path d="M20 6v12"/>',
  stop: '<rect x="7" y="7" width="10" height="10" rx="1.5" fill="currentColor" stroke="none"/>',
  dot: '<circle cx="12" cy="12" r="4.5" fill="currentColor" stroke="none"/>',
  ring: '<circle cx="12" cy="12" r="5"/>',
  dash: '<path d="M7 12h10"/>',
  clapper: '<path d="M4 10.5h16V19a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 19z"/><path d="m3.6 10.5-.5-2.7a1.5 1.5 0 0 1 1.2-1.7L17 3.8a1.5 1.5 0 0 1 1.7 1.2l.5 2.7z"/><path d="m8 5.3 2.6 3.6M13 4.4l2.6 3.6"/>',
};
const ic = (name, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[name]}</svg>`;
const fileUrl = (pid, rel) => `/files/${encodeURIComponent(pid)}/${rel.split('/').map(encodeURIComponent).join('/')}`;

let META = null;
let EVENTS = null;
const jobsById = new Map(); // live job status from the server
let current = { pid: null, project: null, dirty: false, logJob: null };

// ---------------------------------------------------------------- helpers
async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, {
    method,
    headers: { 'x-studio': '1', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && !path.startsWith('/api/login')) {
    location.hash = '#/login';
    throw new Error(data.error || 'Please log in.');
  }
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

function toast(msg, kind = '') {
  const t = document.createElement('div');
  t.className = `toast ${kind}`;
  t.textContent = msg;
  document.getElementById('toasts').append(t);
  setTimeout(() => t.remove(), 6000);
}

const qs = (sel, root = document) => root.querySelector(sel);
const qsa = (sel, root = document) => [...root.querySelectorAll(sel)];
function on(sel, ev, fn, root = document) {
  qsa(sel, root).forEach((el) => el.addEventListener(ev, fn));
}

async function busy(btn, fn) {
  const old = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = `<span class="spin"></span> ${old}`;
  try {
    return await fn();
  } catch (e) {
    toast(e.message, 'bad');
  } finally {
    btn.disabled = false;
    btn.innerHTML = old;
  }
}

function pill(ok, yes, no) {
  return `<span class="pill ${ok ? 'good' : 'bad'}">${esc(ok ? yes : no)}</span>`;
}

function jobPill(j) {
  const cls = { running: 'run', done: 'good', failed: 'bad', stopped: 'warn' }[j.status] || '';
  const label = j.status === 'running' ? `running ${j.total ? `${j.done}/${j.total}` : ''}` : j.status;
  return `<span class="pill ${cls}">${j.status === 'running' ? '<span class="spin"></span> ' : ''}${esc(label)}</span>`;
}

// ---- usage helpers
const pct = (u) => (u == null || Number.isNaN(u) ? '–' : `${Math.round(u * 100)}%`);
function untilText(ms) {
  if (!ms) return '';
  const d = ms - Date.now();
  if (d <= 0) return 'resets now';
  const h = Math.floor(d / 36e5);
  const m = Math.floor((d % 36e5) / 6e4);
  return h >= 24 ? `resets ${new Date(ms).toLocaleDateString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })}` : `resets in ${h ? `${h}h ` : ''}${m}m`;
}
function agoText(ms) {
  if (!ms) return 'never';
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(ms).toLocaleString();
}
function limitBar(label, w) {
  if (!w) return `<div class="limit"><div class="row small"><span class="grow">${esc(label)}</span><span class="muted">unknown</span></div><div class="bar"><i style="width:0"></i></div></div>`;
  const u = Math.max(0, Math.min(1, w.utilization || 0));
  const cls = u >= 0.9 ? 'bad' : u >= 0.7 ? 'warn' : '';
  return `<div class="limit"><div class="row small"><span class="grow">${esc(label)}</span><b>${pct(u)} used</b><span class="muted">${esc(untilText(w.resetsAt))}</span></div>
    <div class="bar ${cls}"><i style="width:${Math.max(2, u * 100)}%"></i></div></div>`;
}
const fmtTokens = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(n || 0));
const arrow = (a, b, f) => (a == null && b == null ? '–' : `${f(a)} → ${f(b)}`);

/** Usage of one run: Claude plan before/after and tokens; Google spend before/after. */
function usageBox(u) {
  if (!u) return '';
  const c = u.claude;
  const g = u.google;
  const parts = [];
  if (c.calls) {
    parts.push(`<div><div class="lbl">Claude plan</div>
      <div class="small">5-hour: <b>${arrow(c.before?.five_hour?.utilization, c.after?.five_hour?.utilization, pct)}</b> · weekly: <b>${arrow(c.before?.seven_day?.utilization, c.after?.seven_day?.utilization, pct)}</b></div>
      <div class="small muted">${c.calls} call${c.calls > 1 ? 's' : ''} · ${fmtTokens(c.input_tokens)} in / ${fmtTokens(c.output_tokens)} out · ${money(c.api_equivalent_usd)} API value (covered by your plan)</div></div>`);
  }
  if (g.usd || g.spent_before !== g.spent_after) {
    parts.push(`<div><div class="lbl">Google (estimate)</div>
      <div class="small">This run: <b>${money(g.usd)}</b> · project spent <b>${arrow(g.spent_before, g.spent_after, money)}</b>${g.budget != null ? ` of ${money(g.budget)}` : ''}</div></div>`);
  }
  return parts.length ? `<div class="usage-box">${parts.join('')}</div>` : '';
}

// ---------------------------------------------------------------- router
const routes = [
  [/^#\/login$/, viewLogin],
  [/^#\/setup$/, viewSetup],
  [/^#\/new$/, viewNew],
  [/^#\/settings$/, viewSettings],
  [/^#\/usage$/, viewUsage],
  [/^#\/p\/([a-z0-9-]+)(?:\/([a-z]+))?(?:\/(\d+))?$/, viewProject],
  [/^#?\/?$/, viewProjects],
];

let lastHash = location.hash;
async function render(e) {
  const hash = (location.hash || '#/').split('?')[0];
  if (e?.type === 'hashchange' && current.dirty) {
    if (!confirm('You have unsaved changes. Leave this page?')) {
      history.replaceState(null, '', lastHash); // stay, without another hashchange
      return;
    }
  }
  lastHash = location.hash;
  current.dirty = false;
  const pidNow = (hash.match(/^#\/p\/([a-z0-9-]+)/) || [])[1] || null;
  if (pidNow !== current.pid) current = { pid: null, project: null, dirty: false, logJob: null };
  const authed = !['#/login', '#/setup'].includes(hash);
  qs('#top').hidden = !authed;
  qsa('[data-nav]').forEach((a) => a.classList.toggle('on', (hash === '#/' && a.dataset.nav === 'projects') || hash === `#/${a.dataset.nav}`));
  for (const [re, view] of routes) {
    const m = hash.match(re);
    if (m) {
      try {
        await view(...m.slice(1));
      } catch (e) {
        if (!/log in/i.test(e.message)) $app.innerHTML = `<div class="errbox">${esc(e.message)}</div>`;
      }
      return;
    }
  }
  location.hash = '#/';
}

// ---------------------------------------------------------------- auth
function authForm(title, sub, button) {
  return `<div class="auth card">
    <span class="logo">${ic('clapper')}</span>
    <h1>${esc(title)}</h1>
    <p class="muted" style="text-align:center">${esc(sub)}</p>
    <form id="auth">
      <div class="field"><label>Username</label><input name="username" autocomplete="username" required></div>
      <div class="field"><label>Password</label><input name="password" type="password" autocomplete="${button === 'Log in' ? 'current-password' : 'new-password'}" required></div>
      <div id="auth-err"></div>
      <button style="width:100%;justify-content:center">${esc(button)}</button>
    </form>
  </div>`;
}

async function viewLogin() {
  const s = await api('/api/session');
  if (s.needsSetup) return (location.hash = '#/setup');
  if (s.user) return (location.hash = '#/');
  $app.innerHTML = authForm('AI Drama Studio', 'Log in to your local studio.', 'Log in');
  bindAuth('/api/login');
}

async function viewSetup() {
  const s = await api('/api/session');
  if (!s.needsSetup) return (location.hash = '#/login');
  $app.innerHTML = authForm('Welcome', 'Create the account for this computer. It is stored only here, password hashed.', 'Create account');
  bindAuth('/api/setup');
}

function bindAuth(url) {
  qs('#auth').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    try {
      await api(url, { method: 'POST', body: { username: f.get('username'), password: f.get('password') } });
      startEvents();
      location.hash = '#/';
    } catch (err) {
      qs('#auth-err').innerHTML = `<div class="errbox" style="margin-bottom:12px">${esc(err.message)}</div>`;
    }
  });
}

qs('#logout').addEventListener('click', async () => {
  await api('/api/logout', { method: 'POST' }).catch(() => {});
  EVENTS?.close();
  EVENTS = null;
  location.hash = '#/login';
});

// ---------------------------------------------------------------- live updates and notifications
function startEvents() {
  if (EVENTS) return;
  loadAccounts();
  EVENTS = new EventSource('/api/events');
  EVENTS.addEventListener('job', (e) => {
    const j = JSON.parse(e.data);
    jobsById.set(j.id, j);
    updateRunning();
    if (current.pid === j.projectId) liveRefresh();
    if (current.pid === j.projectId) {
      const el = qs(`[data-job="${j.id}"] .jstatus`);
      if (el) el.innerHTML = jobPill(j);
      const bar = qs(`[data-job="${j.id}"] .bar > i`);
      if (bar) bar.style.width = `${j.total ? Math.round((100 * j.done) / j.total) : 5}%`;
    }
  });
  EVENTS.addEventListener('log', (e) => {
    const { id, line } = JSON.parse(e.data);
    if (/^▶|saved|ERROR/.test(line.trim()) && jobsById.get(id)?.projectId === current.pid) liveRefresh();
    if (current.logJob === id) {
      const box = qs('#joblog');
      if (box) {
        const atBottom = box.scrollTop + box.clientHeight >= box.scrollHeight - 30;
        const div = document.createElement('div');
        if (/ERROR/.test(line)) div.className = 'err';
        div.textContent = line;
        box.append(div);
        if (atBottom) box.scrollTop = box.scrollHeight;
      }
    }
  });
  EVENTS.addEventListener('finished', (e) => {
    const j = JSON.parse(e.data);
    const ok = j.status === 'done';
    const msg = `${j.title}: ${ok ? 'finished' : j.status}${j.error ? ` — ${j.error}` : ''}`;
    toast(msg, ok ? 'good' : 'bad');
    if ('Notification' in window && Notification.permission === 'granted' && document.hidden) {
      new Notification(ok ? 'AI Drama Studio: done' : 'AI Drama Studio: needs attention', { body: msg });
    }
    loadAccounts();
    if ((current.pid === j.projectId || location.hash.startsWith('#/usage')) && !current.dirty) render();
  });
}

/** Re-draw the live part of the open project tab (at most about once a second). */
let liveTimer = null;
function liveRefresh() {
  if (!current.live || liveTimer) return;
  liveTimer = setTimeout(async () => {
    liveTimer = null;
    try {
      await current.live?.();
    } catch {
      // the next event retries
    }
  }, 1000);
}

/** Click anything with data-zoom="url" (image) or data-zoom-video="url" to see it full size. */
document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-zoom],[data-zoom-video]');
  if (!t) return;
  e.preventDefault();
  const box = document.createElement('div');
  box.className = 'lightbox';
  box.innerHTML = t.dataset.zoomVideo
    ? `<video src="${t.dataset.zoomVideo}" controls autoplay></video>`
    : `<img src="${t.dataset.zoom}" alt="">`;
  box.innerHTML += `<div class="cap">${esc(t.dataset.caption || '')} <span class="muted">· click or Esc to close</span></div>`;
  const close = () => {
    box.remove();
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (k) => k.key === 'Escape' && close();
  box.addEventListener('click', (k) => k.target.tagName !== 'VIDEO' && close());
  document.addEventListener('keydown', onKey);
  document.body.append(box);
});

function updateRunning() {
  const running = [...jobsById.values()].filter((j) => j.status === 'running');
  const el = qs('#running');
  el.hidden = !running.length;
  el.innerHTML = `<span class="spin"></span> ${running.length} running`;
  el.style.cursor = 'pointer';
  el.onclick = () => running[0] && (location.hash = `#/p/${running[0].projectId}/activity`);
}

/** Header: which Claude and Google accounts the studio is using. */
async function loadAccounts() {
  const el = qs('#accounts');
  try {
    const { claude, google, limits } = await api('/api/accounts');
    const five = limits?.five_hour;
    el.innerHTML =
      `<span class="acct ${claude.ok ? '' : 'off'}">Claude <b>${esc(claude.ok ? claude.email || 'signed in' : 'not signed in')}</b>${claude.plan ? ` · ${esc(claude.plan)}` : ''}${five ? ` · <b>${pct(five.utilization)}</b> of 5h` : ''}</span>` +
      `<span class="acct ${google.ok ? '' : 'off'}">Google <b>${esc(google.ok ? google.email || 'signed in' : 'not signed in')}</b></span>`;
  } catch {
    el.innerHTML = '';
  }
}

function setupNotifyButton() {
  const b = qs('#notify-btn');
  if (!('Notification' in window) || Notification.permission !== 'default') return (b.hidden = true);
  b.hidden = false;
  b.onclick = async () => {
    const p = await Notification.requestPermission();
    b.hidden = true;
    if (p === 'granted') toast('Notifications on: you will hear when long jobs finish.', 'good');
  };
}

// ---------------------------------------------------------------- projects list
async function viewProjects() {
  const list = await api('/api/projects');
  const jobs = await api('/api/jobs');
  jobs.forEach((j) => jobsById.set(j.id, j));
  updateRunning();
  $app.innerHTML = `
    <div class="head">
      <div><h1>Your dramas</h1><p class="muted">Drop an idea; Claude writes it, Google films it, you approve every cost.</p></div>
      <div class="row"><button class="ghost" id="import-btn" title="Open a .drama.zip exported from AI Drama Studio">Import</button><input type="file" id="import-file" accept=".zip,application/zip" hidden>
        <a class="btn" href="#/new">${ic('plus')} New drama</a></div>
    </div>
    <div id="setup-banner"></div>
    <div class="card" id="import-log" hidden></div>
    ${list.length ? `<div class="projects">${list.map(projectCard).join('')}</div>`
      : `<div class="empty"><h2>No dramas yet</h2><p>Start with one sentence: who, what goes wrong, and why we keep watching.</p><div class="row" style="justify-content:center"><a class="btn" href="#/new">Start a drama</a><a class="btn ghost" href="#/new?brainstorm=1">${ic('chat')} No idea yet? Brainstorm with Claude</a></div></div>`}`;
  $app.insertAdjacentHTML('beforeend', '<section id="samples"></section>');
  drawSamples();
  bindImport();
  // First run: point to the one-click setup when a tool or sign-in is missing.
  api('/api/system').then((sys) => {
    const need = [!sys.claude.ok && 'Claude Code', sys.claude.ok && !sys.claudeLogin.ok && 'Claude sign-in', !sys.python.ok && 'Python', !sys.ffmpeg.ok && 'ffmpeg',
      !sys.gcloud.ok && 'Google Cloud CLI', sys.gcloud.ok && !sys.googleAuth.ok && 'Google sign-in', !sys.vertexProject.ok && 'Google Cloud project'].filter(Boolean);
    const box = qs('#setup-banner');
    if (box && need.length) {
      box.innerHTML = `<div class="warnbox setup-banner">${ic('alert')}<span class="grow">Finish setup to start making dramas. Missing: ${esc(need.join(', '))}.</span><a class="btn small" href="#/settings">Set up</a></div>`;
    }
  }).catch(() => {});
}

// ---- drama packages: import a .drama.zip, download a sample
function bindImport() {
  const input = qs('#import-file');
  qs('#import-btn').onclick = () => input.click();
  input.onchange = () => {
    const f = input.files[0];
    input.value = '';
    if (!f) return;
    const box = qs('#import-log');
    box.hidden = false;
    box.innerHTML = `<div class="row"><b class="grow">Importing ${esc(f.name)}</b><span class="small muted" id="imp-pct">0%</span></div><div class="bar" style="margin-top:10px"><i id="imp-bar" style="width:0%"></i></div>`;
    // XMLHttpRequest reports upload progress (fetch does not); the file streams, it is never read into memory.
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/import');
    xhr.setRequestHeader('x-studio', '1');
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.upload.onprogress = (e) => {
      if (!e.lengthComputable) return;
      const p = Math.round((100 * e.loaded) / e.total);
      qs('#imp-bar').style.width = `${p}%`;
      qs('#imp-pct').textContent = p < 100 ? `${p}% sent` : 'unpacking…';
    };
    xhr.onload = () => {
      let r = {};
      try {
        r = JSON.parse(xhr.responseText);
      } catch {}
      if (xhr.status >= 400 || !r.id) {
        box.innerHTML = `<div class="errbox">${esc(r.error || 'Import failed.')}</div>`;
        return;
      }
      toast(`Imported "${r.title}".`, 'good');
      location.hash = `#/p/${r.id}`;
    };
    xhr.onerror = () => (box.innerHTML = '<div class="errbox">Import failed: the upload was interrupted.</div>');
    xhr.send(f);
  };
}

async function drawSamples() {
  const box = qs('#samples');
  if (!box) return;
  const [list, jobs] = await Promise.all([api('/api/samples'), api('/api/jobs')]);
  const running = jobs.find((j) => j.type === 'import' && j.status === 'running');
  if (!list.length) return;
  box.innerHTML = `<div class="head" style="margin-top:34px"><div><h2 style="margin:0">Sample dramas</h2><p class="muted" style="margin:4px 0 0">See what the studio makes. A sample comes with every script, character, frame, clip and finished episode, so you can open, edit, re-assemble or extend it.</p></div></div>
    <div class="card" id="sample-log" hidden></div>
    <div class="samples">${list.map((s) => `<div class="sample">
      <div class="poster" style="background-image:url('${esc(s.poster)}')"></div>
      <div class="body">
        <b>${esc(s.title)}</b>
        <p class="small muted" style="margin:0">${esc(s.blurb)}</p>
        <div class="small muted">${s.episodes} episodes · ${esc(s.languages)}${s.size_mb ? ` · ${s.size_mb >= 1000 ? `${(s.size_mb / 1000).toFixed(1)} GB` : `${Math.round(s.size_mb)} MB`} download` : ''}</div>
        <div class="row" style="margin-top:4px">${s.installed
          ? `<a class="btn small" href="#/p/${esc(s.installed)}">Open</a><span class="small muted">Downloaded</span>`
          : `<button class="small" data-sample="${esc(s.id)}" ${running ? 'disabled' : ''}>Download sample</button><span class="small muted">Free. Nothing is generated.</span>`}</div>
      </div></div>`).join('')}</div>`;
  on('[data-sample]', 'click', (e) => {
    const b = e.currentTarget;
    busy(b, async () => {
      const job = await api(`/api/samples/${b.dataset.sample}/install`, { method: 'POST' });
      watchJobBox(job, '#sample-log', 'Sample downloaded. It is in Your dramas.');
    });
  }, box);
  if (running) watchJobBox(running, '#sample-log', 'Sample downloaded. It is in Your dramas.');
}

function projectCard(p) {
  const pct = p.episodes ? Math.round((100 * (p.written + p.finished)) / (2 * p.episodes)) : 0;
  const running = [...jobsById.values()].find((j) => j.projectId === p.id && j.status === 'running');
  return `<a class="pcard" href="#/p/${esc(p.id)}">
    <div class="poster" ${p.poster ? `style="background-image:url('${fileUrl(p.id, p.poster)}')"` : ''}>${p.poster ? '' : ic('clapper')}</div>
    <div class="body">
      <div class="row"><b class="grow">${esc(p.title)}</b>${running ? '<span class="pill run"><span class="spin"></span> working</span>' : `<span class="pill">${esc(p.stage)}</span>`}</div>
      <div class="idea">${esc(p.idea)}</div>
      <div class="bar"><i style="width:${pct}%"></i></div>
      <div class="row small muted"><span class="grow">${p.written}/${p.episodes} written · ${p.finished} finished</span><span>${money(p.spent_usd)} / ${money(p.budget_usd)}</span></div>
    </div>
  </a>`;
}

// ---------------------------------------------------------------- options form (new project and Options tab)
function optionsForm(o, budget) {
  const q = META.quality;
  return `
  <div class="grid3">
    <div class="field"><label>Episodes</label><input name="episode_count" type="number" min="1" max="100" value="${o.episode_count}"></div>
    <div class="field"><label>Episode length</label><select name="episode_seconds">${[30, 60, 90, 120].map((s) => `<option value="${s}" ${s === o.episode_seconds ? 'selected' : ''}>${s} seconds</option>`).join('')}</select></div>
    <div class="field"><label>Budget for this drama (USD)</label><input name="budget_usd" type="number" min="0" step="1" value="${budget}"></div>
  </div>
  <div class="field"><label>Languages (every line is written in each)</label>
    <div class="chips">${Object.entries(META.languages).map(([k, v]) => `<label class="chip ${o.languages.includes(k) ? 'on' : ''}"><input type="checkbox" name="languages" value="${k}" ${o.languages.includes(k) ? 'checked' : ''}> ${esc(v)}</label>`).join('')}</div>
  </div>
  <div class="grid3">
    <div class="field"><label>Video quality</label><select name="quality">${Object.entries(q).map(([k, v]) => `<option value="${k}" ${k === o.quality ? 'selected' : ''}>${esc(v.label)} · ~$${v.price.with_audio}/s with sound</option>`).join('')}</select></div>
    <div class="field"><label>Resolution</label><select name="resolution">${['720p', '1080p'].map((r) => `<option ${r === o.resolution ? 'selected' : ''}>${r}</option>`).join('')}</select></div>
    <div class="field"><label>Image size</label><select name="image_size">${['1K', '2K'].map((r) => `<option ${r === o.image_size ? 'selected' : ''}>${r}</option>`).join('')}</select></div>
  </div>
  <div class="field"><label>How each language gets its dialogue</label>
    <div class="row small" style="margin-bottom:8px"><span class="muted">Quick choice:</span>
      <button type="button" class="ghost small" data-preset="speak">All speak on screen</button>
      <button type="button" class="ghost small" data-preset="dub">First speaks, others dubbed</button>
      <button type="button" class="ghost small" data-preset="voiceover">All voice-over</button></div>
    <div id="modes"></div>
    <div class="modes-help small muted">
      <div><b>Speaks on screen</b>: its own video where characters say the lines (real lip sync). Video cost for this language.</div>
      <div><b>Dubbed</b>: reuses the video of the first language that speaks on screen; its speech is replaced by AI voices in this language. Lips follow the other language. No extra video cost, only voices (cents).</div>
      <div><b>Voice-over</b>: one shared silent video for all voice-over languages (paid once), plus AI voices.</div>
    </div>
  </div>
  <div class="field" id="ambient-field"><label class="chip" style="display:inline-flex"><input type="checkbox" name="ambient_sound" ${o.ambient_sound ? 'checked' : ''}> Sound effects in the shared voice-over video</label></div>
  <div class="field"><label>Visual style (added to every image and video prompt)</label><textarea name="style" rows="2" style="min-height:60px">${esc(o.style)}</textarea></div>
  <p class="muted small" id="cost-preview"></p>`;
}

function readOptions(form) {
  const f = new FormData(form);
  return {
    options: {
      episode_count: Number(f.get('episode_count')),
      episode_seconds: Number(f.get('episode_seconds')),
      languages: f.getAll('languages'),
      quality: f.get('quality'),
      resolution: f.get('resolution'),
      image_size: f.get('image_size'),
      lang_modes: Object.fromEntries(f.getAll('languages').map((l) => [l, form._modes?.[l] || 'speak'])),
      ambient_sound: f.get('ambient_sound') === 'on',
      style: f.get('style'),
    },
    budget_usd: Number(f.get('budget_usd')),
  };
}

const MODE_LABEL = { speak: 'Speaks on screen', dub: 'Dubbed', voiceover: 'Voice-over' };

/** Rough cost per episode for a mix of per-language modes (same rules as the server's exact estimate). */
function roughCost(o) {
  const q = META.quality[o.quality];
  const secs = o.episode_seconds;
  const modes = o.lang_modes;
  const speak = o.languages.filter((l) => modes[l] === 'speak');
  const voiced = o.languages.filter((l) => modes[l] !== 'speak');
  const hasVO = o.languages.some((l) => modes[l] === 'voiceover');
  const parts = [];
  const images = Math.ceil(secs / 7) * 0.05;
  parts.push(['Start frames', images]);
  if (speak.length) parts.push([`Video speaking ${speak.join(', ')} (${speak.length}×)`, secs * q.price.with_audio * speak.length]);
  if (hasVO) parts.push(['Shared voice-over video (once)', secs * q.price[o.ambient_sound ? 'with_audio' : 'silent']]);
  if (voiced.length) parts.push([`AI voices ${voiced.join(', ')}`, voiced.length * secs * 15 * 0.02 / 1000]);
  const total = parts.reduce((a, [, v]) => a + v, 0);
  // what it would cost if every language spoke on screen, to show the saving
  const allSpeak = images + secs * q.price.with_audio * o.languages.length;
  return { parts, total, allSpeak };
}

function bindOptions(form) {
  const init = (form.querySelector('[name=languages]:checked') && form._modesInit) || {};
  form._modes = { ...init };
  let shownKey = null;
  const drawModes = (langs) => {
    const src = langs.find((l) => form._modes[l] === 'speak');
    qs('#modes', form).innerHTML = langs.length ? `<table class="modes"><tbody>${langs.map((l) => {
      const m = form._modes[l] || 'speak';
      return `<tr><td style="width:120px"><b>${esc(META.languages[l])}</b></td><td><div class="seg">${['speak', 'dub', 'voiceover'].map((k) =>
        `<button type="button" class="${m === k ? 'on' : ''}" data-lang="${l}" data-mode="${k}" ${k === 'dub' && !src ? 'title="Needs a language that speaks on screen"' : ''}>${MODE_LABEL[k]}</button>`).join('')}</div></td>
        <td class="small muted">${m === 'dub' ? (src ? `lips follow ${esc(META.languages[src])}` : '<span style="color:var(--bad)">needs a language that speaks on screen</span>') : m === 'voiceover' ? 'shared silent video' : 'own lip-synced video'}</td></tr>`;
    }).join('')}</tbody></table>` : '<p class="small muted">Pick at least one language.</p>';
  };
  const update = () => {
    qsa('.chip', form).forEach((c) => {
      const i = qs('input', c);
      if (i) c.classList.toggle('on', i.checked);
    });
    const langs = qsa('[name=languages]:checked', form).map((i) => i.value);
    for (const l of langs) if (!form._modes[l]) form._modes[l] = langs.length > 1 && langs.some((x) => form._modes[x] === 'speak') && l !== langs[0] ? 'dub' : 'speak';
    const key = langs.join(',') + JSON.stringify(form._modes);
    if (key !== shownKey) {
      shownKey = key;
      drawModes(langs);
    }
    const { options: o } = readOptions(form);
    qs('#ambient-field', form).hidden = !o.languages.some((l) => o.lang_modes[l] === 'voiceover');
    const c = roughCost(o);
    const n = o.episode_count || 0;
    const saving = c.allSpeak - c.total;
    qs('#cost-preview', form).innerHTML = `<b>Rough cost: ${money(c.total)} per episode, ${money(c.total * n)} for all ${n} episodes.</b>
      ${c.parts.map(([k, v]) => `<br>· ${esc(k)}: ${money(v)}`).join('')}
      ${saving > 0.005 ? `<br><span style="color:var(--good)">Saves ${money(saving * n)} compared with every language speaking on screen.</span>` : ''}
      <br>Writing uses your Claude plan. You approve the exact amount before anything is spent.`;
  };
  form.addEventListener('click', (e) => {
    const b = e.target.closest('[data-mode]');
    if (b) {
      form._modes[b.dataset.lang] = b.dataset.mode;
      update();
      form.dispatchEvent(new Event('input'));
      return;
    }
    const p = e.target.closest('[data-preset]');
    if (p) {
      const langs = qsa('[name=languages]:checked', form).map((i) => i.value);
      langs.forEach((l, i) => (form._modes[l] = p.dataset.preset === 'dub' ? (i === 0 ? 'speak' : 'dub') : p.dataset.preset));
      update();
      form.dispatchEvent(new Event('input'));
    }
  });
  form.addEventListener('input', update);
  form.addEventListener('change', update);
  update();
}

async function ensureMeta() {
  if (!META) META = await api('/api/meta');
}

// ---------------------------------------------------------------- new project
async function viewNew() {
  await ensureMeta();
  const settings = await api('/api/settings');
  $app.innerHTML = `
    <div class="head"><div><h1>New drama</h1><p class="muted">Write the idea in your own words, or brainstorm it with Claude first. You can change everything later.</p></div></div>
    <form id="new" class="stack">
      <div class="card">
        <div class="field"><label>Your idea</label><textarea name="idea" rows="5" required placeholder="e.g. A delivery rider is humiliated at a luxury restaurant; that night we learn he secretly owns the building. Revenge drama set in Mumbai."></textarea></div>
        <div class="row" style="margin:-4px 0 14px"><span class="small muted grow">Not sure what to make, or want a sharper idea?</span>
          <button type="button" class="ghost small" id="open-chat">${ic('chat')} Brainstorm with Claude</button>
          <button type="button" class="ghost small" id="refine-idea">Refine my idea</button></div>
        <div class="field"><label>Title (optional: Claude will suggest one)</label><input name="title" maxlength="120"></div>
      </div>
      <div class="card chat" id="chat" hidden></div>
      <div class="card"><h2>Format and quality</h2>${optionsForm(META.defaults, settings.default_budget_usd)}</div>
      <div class="row end">
        <button type="submit" class="ghost" data-mode="guided">Create, I'll go step by step</button>
        <button type="submit" data-mode="auto">Create and let Claude write everything</button>
      </div>
    </form>`;
  const form = qs('#new');
  form._modesInit = { ...(META.defaults.lang_modes || {}) };
  bindOptions(form);
  setupBrainstorm(form);
  let mode = 'auto';
  on('button[type=submit]', 'click', (e) => (mode = e.currentTarget.dataset.mode), form);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = qs(`button[data-mode="${mode}"]`, form);
    await busy(btn, async () => {
      const f = new FormData(form);
      const { options, budget_usd } = readOptions(form);
      const { id } = await api('/api/projects', { method: 'POST', body: { idea: f.get('idea'), title: f.get('title'), options, budget_usd, chat_id: form._chatId?.() } });
      if (mode === 'auto') {
        await api(`/api/projects/${id}/write`, { method: 'POST', body: { what: 'rest' } });
        toast('Claude is writing your series. You can leave this page; you will be notified.', 'good');
        location.hash = `#/p/${id}`;
      } else {
        location.hash = `#/p/${id}/story`;
      }
    });
  });
}

// ---------------------------------------------------------------- idea chat
// Chats are saved on the server (data/chats/), so history survives closing the browser.
// This tab only remembers which chat is open.
const CHAT_KEY = 'ds_chat_id';
const OLD_CHAT_KEY = 'ds_brainstorm'; // chats from before history was saved: imported once

const STARTERS = [
  "I don't know what to make. Suggest 5 different ideas.",
  'A revenge drama where the hero hides a secret identity.',
  'A love story with a shocking twist, for an Indian audience.',
  'Something set in Nepal that families would binge.',
  'Rebirth: the heroine wakes up before her life was ruined.',
];

const ideaText = (i) => `${i.logline}\n\nOpening hook: ${i.hook}\nTwist: ${i.twist}\nGenre: ${i.genre}. Audience: ${i.audience}.`;

/** The messages of a chat. With actions, each idea gets Use / Refine buttons. */
function chatMessagesHtml(messages, actions = true) {
  return messages.map((m, mi) => m.role === 'user'
    ? `<div class="msg me">${esc(m.content)}</div>`
    : `<div class="msg ai"><div>${esc(m.content)}</div>${(m.ideas || []).map((i, k) => `
        <div class="idea">
          <div class="row"><b class="grow">${esc(i.title)}</b><span class="pill">${esc(i.genre)}</span></div>
          <p style="margin:6px 0">${esc(i.logline)}</p>
          <div class="small"><span class="muted">Hook:</span> ${esc(i.hook)}</div>
          <div class="small"><span class="muted">Twist:</span> ${esc(i.twist)}</div>
          <div class="small"><span class="muted">Why it works:</span> ${esc(i.why)} <span class="muted">· ${esc(i.audience)}</span></div>
          ${actions ? `<div class="row" style="margin-top:8px"><button type="button" class="small" data-use="${mi}:${k}">Use this idea</button><button type="button" class="ghost small" data-refine="${mi}:${k}">Refine this one</button></div>` : ''}
        </div>`).join('')}</div>`).join('');
}

const ago = (iso) => {
  const s = (Date.now() - new Date(iso)) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString();
};

async function importOldChat() {
  let old = [];
  try {
    old = JSON.parse(sessionStorage.getItem(OLD_CHAT_KEY)) || [];
  } catch {}
  sessionStorage.removeItem(OLD_CHAT_KEY);
  if (!old.length || sessionStorage.getItem(CHAT_KEY)) return;
  const c = await api('/api/chats', { method: 'POST', body: { messages: old } });
  sessionStorage.setItem(CHAT_KEY, c.id);
}

function setupBrainstorm(form) {
  const box = qs('#chat');
  let chat = null; // { id, title, messages, projects } once the first message is answered
  let history = null; // list shown when History is open
  let waiting = false;
  const messages = () => chat?.messages || [];

  const setChat = (c) => {
    chat = c;
    if (c) sessionStorage.setItem(CHAT_KEY, c.id);
    else sessionStorage.removeItem(CHAT_KEY);
  };

  const historyHtml = () => `
    <div class="chat-history">
      ${history.length ? history.map((c) => `
        <div class="hist ${c.id === chat?.id ? 'on' : ''}">
          <button type="button" class="link grow" data-open="${c.id}"><b>${esc(c.title)}</b>
            <span class="small muted">${ago(c.updated)} · ${c.messages} messages${c.ideas ? ` · ${c.ideas} ideas` : ''}${c.projects.length ? ` · made ${c.projects.length} drama${c.projects.length > 1 ? 's' : ''}` : ''}</span></button>
          <button type="button" class="ghost small" data-rename="${c.id}" title="Rename" aria-label="Rename">${ic('pencil')}</button>
          <button type="button" class="ghost small" data-del="${c.id}" title="Delete" aria-label="Delete">${ic('trash')}</button>
        </div>`).join('') : '<p class="muted">No saved chats yet. Your chats are saved here automatically.</p>'}
    </div>`;

  const draw = () => {
    const list = messages();
    box.innerHTML = `
      <div class="row" style="margin-bottom:10px"><h2 class="grow" style="margin:0">${chat ? esc(chat.title) : 'Brainstorm with Claude'}</h2>
        <button type="button" class="ghost small" id="chat-history">${history ? 'Back to chat' : `${ic('history')} History`}</button>
        <button type="button" class="ghost small" id="chat-new" ${chat ? '' : 'hidden'}>${ic('plus')} New chat</button>
        <button type="button" class="ghost small" id="chat-close">Hide</button></div>
      ${history ? historyHtml() : `
      <div class="msgs" id="msgs">
        ${list.length ? '' : `<p class="muted">Tell Claude anything: a feeling, a place, a show you liked, or nothing at all. It suggests ideas, asks a question or two, and helps you shape one. Pick one with <b>Use this idea</b>. Chats are saved in <b>History</b>.</p>
          <div class="chips">${STARTERS.map((t, k) => `<button type="button" class="chip" data-start="${k}">${esc(t)}</button>`).join('')}</div>`}
        ${chatMessagesHtml(list)}
        ${waiting ? `<div class="msg me">${esc(waiting)}</div><div class="msg ai muted"><span class="spin"></span> Claude is thinking…</div>` : ''}
      </div>
      <div class="ask" style="margin-top:10px"><input id="chat-in" placeholder="Type your thoughts, or answer Claude's question…" ${waiting ? 'disabled' : ''}><button type="button" id="chat-send" ${waiting ? 'disabled' : ''}>Send</button></div>`}`;
    qs('#chat-close', box).onclick = () => (box.hidden = true);
    qs('#chat-new', box).onclick = () => {
      setChat(null);
      history = null;
      draw();
    };
    qs('#chat-history', box).onclick = async () => {
      if (history) history = null;
      else history = await api('/api/chats').catch((e) => (toast(e.message, 'bad'), null));
      draw();
    };
    if (history) {
      on('[data-open]', 'click', async (e) => {
        const c = await api(`/api/chats/${e.currentTarget.dataset.open}`).catch((err) => toast(err.message, 'bad'));
        if (!c) return;
        setChat(c);
        history = null;
        draw();
      }, box);
      on('[data-rename]', 'click', async (e) => {
        const id = e.currentTarget.dataset.rename;
        const title = prompt('Name this chat', history.find((c) => c.id === id)?.title || '');
        if (!title?.trim()) return;
        const c = await api(`/api/chats/${id}`, { method: 'PUT', body: { title } }).catch((err) => toast(err.message, 'bad'));
        if (!c) return;
        if (chat?.id === id) chat.title = c.title;
        history = await api('/api/chats');
        draw();
      }, box);
      on('[data-del]', 'click', async (e) => {
        const id = e.currentTarget.dataset.del;
        const c = history.find((x) => x.id === id);
        const kept = c.projects.length ? ' Dramas made from it keep their own copy.' : '';
        if (!confirm(`Delete "${c.title}" from history? This cannot be undone.${kept}`)) return;
        await api(`/api/chats/${id}`, { method: 'DELETE' }).catch((err) => toast(err.message, 'bad'));
        if (chat?.id === id) setChat(null);
        history = await api('/api/chats');
        draw();
      }, box);
      return;
    }
    const msgs = qs('#msgs', box);
    msgs.scrollTop = msgs.scrollHeight;
    on('[data-start]', 'click', (e) => send(STARTERS[Number(e.currentTarget.dataset.start)]), box);
    const pick = (attr) => (e) => {
      const [mi, k] = e.currentTarget.dataset[attr].split(':').map(Number);
      return list[mi].ideas[k];
    };
    on('[data-use]', 'click', (e) => {
      const i = pick('use')(e);
      form.elements.idea.value = ideaText(i);
      form.elements.title.value = i.title;
      form.elements.idea.scrollIntoView({ behavior: 'smooth', block: 'center' });
      toast(`"${i.title}" is now your idea. Edit it freely, then create the drama.`, 'good');
    }, box);
    on('[data-refine]', 'click', (e) => {
      const i = pick('refine')(e);
      send(`Let's go with "${i.title}". Make it stronger: sharper hook, clearer enemy, a bigger twist. Ask me if you need anything.`);
    }, box);
    const input = qs('#chat-in', box);
    qs('#chat-send', box).onclick = () => send(input.value);
    input.onkeydown = (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        send(input.value);
      }
    };
    if (!waiting) input.focus({ preventScroll: true });
  };

  async function send(text) {
    text = String(text || '').trim();
    if (!text || waiting) return;
    waiting = text;
    draw();
    try {
      const { options } = readOptions(form);
      const c = await api('/api/brainstorm', { method: 'POST', body: { chat_id: chat?.id, text, options } });
      setChat(c);
      loadAccounts();
    } catch (e) {
      toast(e.message, 'bad');
      waiting = false;
      draw();
      qs('#chat-in', box).value = text; // let the user try again
      return;
    }
    waiting = false;
    draw();
  }

  const open = () => {
    box.hidden = false;
    draw();
    box.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  qs('#open-chat').onclick = open;
  qs('#refine-idea').onclick = () => {
    const idea = form.elements.idea.value.trim();
    if (!idea) return toast('Write your idea first, or press Brainstorm with Claude.');
    open();
    send(`Here is my idea. Help me make it a hit short drama: ${idea}`);
  };
  form._chatId = () => (chat?.messages.length ? chat.id : null);

  (async () => {
    await importOldChat().catch(() => {});
    const want = (location.hash.match(/[?&]chat=([a-f0-9]{12})/) || [])[1] || sessionStorage.getItem(CHAT_KEY);
    if (want) setChat(await api(`/api/chats/${want}`).catch(() => null));
    if (chat || /brainstorm=1|chat=/.test(location.hash)) open();
  })();
}

// ---------------------------------------------------------------- project page
const TABS = [
  ['overview', 'Overview'],
  ['story', 'Story'],
  ['characters', 'Characters'],
  ['episodes', 'Episodes'],
  ['generate', 'Generate'],
  ['files', 'Files'],
  ['export', 'Export'],
  ['activity', 'Activity'],
  ['options', 'Options'],
];

async function viewProject(pid, tab = 'overview', sub) {
  await ensureMeta();
  const P = await api(`/api/projects/${pid}`);
  P.jobs.forEach((j) => jobsById.set(j.id, j));
  updateRunning();
  if (tab !== 'activity') current.logJob = null;
  if (tab !== 'story') current.manualStory = false;
  if (tab !== 'episodes') current.manualEp = false;
  current = { ...current, pid, project: P, live: null };
  const writing = P.jobs.find((j) => j.type === 'write' && j.status === 'running');
  $app.innerHTML = `
    <div class="head">
      <div class="ptitle"><h1>${esc(P.title)}</h1><p class="muted clamp" title="${esc(P.idea)}">${esc(P.idea)}</p></div>
      <div class="meta"><span>${P.options.episode_count} × ${P.options.episode_seconds}s</span><span>${P.options.languages.map((l) => `${META.languages[l]} <i>${MODE_LABEL[P.modes[l]].toLowerCase()}</i>`).join(', ')}</span><span>${money(P.spent_usd)} <i>of ${money(P.budget_usd)}</i></span></div>
    </div>
    <div class="tabs">${TABS.map(([k, v]) => `<a href="#/p/${pid}/${k}" class="${k === tab ? 'on' : ''}">${v}</a>`).join('')}</div>
    ${writing && !['activity'].includes(tab) ? jobCard(writing) : ''}
    <div id="tab"></div>`;
  const el = qs('#tab');
  const views = { overview: tabOverview, story: tabStory, characters: tabCharacters, episodes: sub ? tabEpisode : tabEpisodes, generate: tabGenerate, files: tabFiles, export: tabExport, activity: tabActivity, options: tabOptions };
  await (views[tab] || tabOverview)(el, P, sub ? Number(sub) : undefined);
}

function jobCard(j) {
  return `<div class="card" data-job="${esc(j.id)}" style="margin-bottom:16px">
    <div class="row"><b class="grow">${esc(j.title)}</b><span class="jstatus">${jobPill(j)}</span><a class="small" href="#/p/${esc(j.projectId)}/activity">Details</a></div>
    <div class="bar" style="margin-top:10px"><i style="width:${j.total ? Math.round((100 * j.done) / j.total) : 5}%"></i></div>
  </div>`;
}

async function startWrite(P, body, btn) {
  await busy(btn, async () => {
    await api(`/api/projects/${P.id}/write`, { method: 'POST', body });
    toast('Claude is on it. This page updates when it is done.');
    render();
  });
}

// ---- overview
function tabOverview(el, P) {
  const eps = P.episodes;
  const written = eps.filter((e) => e.written).length;
  const imgs = eps.reduce((a, e) => a + e.images, 0);
  const shots = eps.reduce((a, e) => a + e.shots, 0);
  const finals = eps.filter((e) => e.written && Object.values(e.finals).every(Boolean));
  const busyWrite = P.jobs.some((j) => j.type === 'write' && j.status === 'running');
  let next;
  if (!P.hasBible) {
    next = `<h2>1 · Story</h2><p class="muted">Let Claude turn your idea into a series bible and an outline of all ${P.options.episode_count} episodes, or write it yourself.</p>
      <div class="row"><button id="go-all" ${busyWrite ? 'disabled' : ''}>Claude: write everything (story, cast, all episodes)</button><a class="btn ghost" href="#/p/${P.id}/story">Write the story myself</a></div>`;
  } else if (written < eps.length) {
    next = `<h2>Writing</h2><p class="muted">${written} of ${eps.length} episodes written. Claude writes the rest one by one, keeping continuity.</p>
      <div class="row"><button id="go-all" ${busyWrite ? 'disabled' : ''}>Claude: write all remaining</button><a href="#/p/${P.id}/episodes">Review episodes</a></div>`;
  } else if (finals.length < eps.length) {
    next = `<h2>Ready to film</h2><p class="muted">Every episode is written. Pick episodes, see the exact cost, approve, and Google makes the images, video and voices.</p>
      <a class="btn" href="#/p/${P.id}/generate">Go to Generate</a>`;
  } else {
    next = `<h2>All episodes finished</h2><p class="muted">Find the videos below and in the project folder.</p>`;
  }
  el.innerHTML = `
    <ol class="steps">
      ${step('Story', P.hasBible ? 'Written' : 'Not yet', P.hasBible)}
      ${step('Characters', `${P.characters.length}`, P.characters.length > 0)}
      ${step('Episodes written', `${written}/${eps.length}`, written === eps.length)}
      ${step('Start frames', `${imgs}/${shots || '–'}`, shots > 0 && imgs === shots)}
      ${step('Finished episodes', `${finals.length}/${eps.length}`, finals.length === eps.length)}
    </ol>
    <div class="card" style="margin-top:16px">${next}</div>
    ${P.idea_chat ? `<div class="card"><div class="row"><div class="grow"><h2 style="margin:0">Idea chat</h2><div class="small muted">This drama came from your chat "${esc(P.idea_chat.title)}" (${P.idea_chat.messages} messages).</div></div><button class="ghost small" id="show-chat">Show the chat</button><a class="btn ghost small" href="#/new?chat=${P.idea_chat.id}">Continue it</a></div><div class="msgs" id="idea-chat" hidden style="margin-top:12px"></div></div>` : ''}
    ${finals.length ? `<div class="card"><h2>Finished</h2><div class="finals">${finals.flatMap((e) => Object.entries(e.finals).map(([l, f]) => `<div><video controls preload="metadata" src="${fileUrl(P.id, f)}"></video><div class="small muted">${e.name} · ${esc(META.languages[l])} · ${esc(e.title)}</div></div>`)).join('')}</div></div>` : ''}
    ${P.jobs.length ? `<div class="card"><h2>Recent activity</h2>${P.jobs.slice(0, 5).map((j) => `<div class="job"><div>${esc(j.title)}<div class="small muted">${new Date(j.started).toLocaleString()}${j.error ? ` · ${esc(j.error)}` : ''}</div></div><div>${jobPill(j)}</div></div>`).join('')}</div>` : ''}`;
  const b = qs('#go-all', el);
  if (b) b.onclick = () => startWrite(P, { what: 'rest' }, b);
  const sc = qs('#show-chat', el);
  if (sc) sc.onclick = async () => {
    const box = qs('#idea-chat', el);
    if (!box.hidden) return ((box.hidden = true), (sc.textContent = 'Show the chat'));
    const c = await api(`/api/projects/${P.id}/idea-chat`).catch((e) => toast(e.message, 'bad'));
    if (!c) return;
    box.innerHTML = chatMessagesHtml(c.messages, false);
    box.hidden = false;
    sc.textContent = 'Hide the chat';
  };
}

const step = (n, v, done) => `<li class="step ${done ? 'done' : ''}"><span class="node">${done ? ic('check') : ''}</span><div class="n">${esc(n)}</div><div class="v">${esc(v)}</div></li>`;

function askBox(id, placeholder) {
  return `<div class="ask"><input id="${id}" placeholder="${esc(placeholder)}"><button class="ghost" id="${id}-go">Ask Claude</button></div>`;
}

// ---- story
async function tabStory(el, P) {
  const data = await api(`/api/projects/${P.id}/bible`);
  const n = P.options.episode_count;
  const outline = Array.from({ length: n }, (_, i) => data.outline[i] || { episode: i + 1, title: '', beat: '' });
  const busyWrite = P.jobs.some((j) => j.type === 'write' && j.status === 'running');
  if (!data.markdown && !current.manualStory) {
    el.innerHTML = `<div class="grid2">
      <div class="card"><h2>Let Claude develop it</h2><p class="muted">Bible (world, tone, rules, arc) and an outline of all ${n} episodes, from your idea.</p>
        <div class="field"><label>Extra direction (optional)</label><textarea id="dir" rows="3" placeholder="e.g. darker ending, a twist in episode 5, keep the cast small"></textarea></div>
        <button id="dev" ${busyWrite ? 'disabled' : ''}>Develop the story</button></div>
      <div class="card"><h2>Write it yourself</h2><p class="muted">Type the bible and the episode outline. Claude can still help later: ask it to change any part.</p>
        <button class="ghost" id="manual">Write it myself</button></div>
    </div>`;
    qs('#dev').onclick = (e) => startWrite(P, { what: 'bible', instruction: qs('#dir').value }, e.currentTarget);
    qs('#manual').onclick = () => {
      current.manualStory = true;
      tabStory(el, P);
    };
    return;
  }
  el.innerHTML = `
    <div class="card">${askBox('ask-bible', 'Tell Claude what to change, e.g. "make Kavya more sympathetic" or "move the wedding to episode 20"')}</div>
    <div class="card">
      <div class="row" style="margin-bottom:10px"><h2 class="grow" style="margin:0">Series bible</h2><span class="muted small">Markdown</span></div>
      <textarea id="bible" class="code" style="min-height:360px">${esc(data.markdown || `# ${P.title}\n\n**Logline:** \n\n## Tone and setting\n\n## Season arc\n`)}</textarea>
    </div>
    <div class="card"><h2>Episode outline</h2>
      <table><thead><tr><th style="width:60px">#</th><th style="width:30%">Title</th><th>What happens (hook → cliffhanger)</th></tr></thead><tbody>
      ${outline.map((e, i) => `<tr><td>${ep2(i + 1)}</td><td><input data-o="title" data-i="${i}" value="${esc(e.title)}"></td><td><textarea data-o="beat" data-i="${i}" rows="2" style="min-height:52px">${esc(e.beat)}</textarea></td></tr>`).join('')}
      </tbody></table>
    </div>
    <div class="row end"><button id="save-bible">Save story</button></div>`;
  el.addEventListener('input', () => (current.dirty = true));
  qs('#ask-bible-go').onclick = (e) => {
    const v = qs('#ask-bible').value.trim();
    if (!v) return toast('Type what Claude should change.');
    current.dirty = false;
    startWrite(P, { what: 'bible', instruction: v }, e.currentTarget);
  };
  qs('#save-bible').onclick = (e) =>
    busy(e.currentTarget, async () => {
      const o = outline.map((x, i) => ({ title: qs(`[data-o=title][data-i="${i}"]`).value, beat: qs(`[data-o=beat][data-i="${i}"]`).value }));
      await api(`/api/projects/${P.id}/bible`, { method: 'PUT', body: { markdown: qs('#bible').value, outline: o } });
      current.dirty = false;
      current.manualStory = false;
      toast('Story saved.', 'good');
    });
}

// ---- files: everything in the project folder, live
const STATUS = {
  done: ['check', 'Done'],
  making: ['dot', 'Making now'],
  pending: ['ring', 'Not made yet'],
  failed: ['x', 'Failed'],
  skipped: ['skip', 'Skipped'],
  stopped: ['stop', 'Stopped'],
  none: ['dash', 'No dialogue'],
};
function statusBadge(x, pendingText) {
  const [icon, word] = STATUS[x.status] || STATUS.pending;
  const text = x.status === 'pending' && pendingText ? pendingText : word;
  return `<span class="st ${x.status}" title="${esc(x.reason || text)}">${ic(icon)}${esc(text)}${x.reason ? `<small>${esc(x.reason)}</small>` : ''}</span>`;
}

async function tabFiles(el, P) {
  const open = new Set(current.filesOpen || [1]);
  const draw = (t) => {
    const url = (x) => `${fileUrl(P.id, x.file)}?v=${x.v || ''}`;
    const cell = (x, kind, caption) => {
      if (x.status !== 'done') return `<td>${statusBadge(x)}</td>`;
      if (kind === 'image') return `<td><button class="thumb" data-zoom="${url(x)}" data-caption="${esc(caption)}" style="background-image:url('${url(x)}')" title="Click to enlarge"></button></td>`;
      if (kind === 'video') return `<td><button class="thumb vid" data-zoom-video="${url(x)}" data-caption="${esc(caption)}" title="Play" aria-label="Play">${ic('play')}</button></td>`;
      return `<td>${statusBadge(x)} <button class="ghost small" data-play="${(x.files || [x.file]).map((f) => fileUrl(P.id, f)).join('|')}" title="Play" aria-label="Play voice">${ic('volume')}${x.count > 1 ? ` ${x.count}` : ''}</button></td>`;
    };
    const all = [...t.refs, ...t.episodes.flatMap((e) => [...e.shots.flatMap((s) => [s.frame, ...s.clips, ...s.voices]), ...e.finals])].filter((x) => x.status !== 'none');
    const count = (st) => all.filter((x) => x.status === st).length;
    el.innerHTML = `
      <div class="card"><div class="row">
        <div class="grow"><h2 style="margin:0">Project folder</h2><div class="small muted mono">${esc(t.folder)}</div></div>
        <button class="ghost small" data-reveal=".">${ic('folder')} Open in ${navigator.platform.startsWith('Mac') ? 'Finder' : 'folder'}</button></div>
        <div class="row small" style="margin-top:10px;gap:14px">
          <span class="st done">${ic('check')}${count('done')} done</span><span class="st making">${ic('dot')}${count('making')} making now</span>
          <span class="st pending">${ic('ring')}${count('pending')} not made yet</span><span class="st failed">${ic('x')}${count('failed')} failed</span>
          ${count('skipped') ? `<span class="st skipped">${ic('skip')}${count('skipped')} skipped</span>` : ''}
          ${t.running ? '<span class="pill run"><span class="spin"></span> Live: this page updates by itself</span>' : ''}</div></div>

      <details class="card files" ${open.has('refs') ? 'open' : ''} data-key="refs"><summary><b>series/refs</b> <span class="muted">· character sheets</span> <span class="grow"></span>${t.refs.filter((r) => r.status === 'done').length}/${t.refs.length}</summary>
        <div class="refgrid">${t.refs.map((r) => `<div class="refcell">${r.status === 'done' ? `<button class="thumb big" data-zoom="${url(r)}" data-caption="${esc(r.name)}: character sheet" style="background-image:url('${url(r)}')"></button>` : `<div class="thumb big empty">${statusBadge(r)}</div>`}<div class="small">${esc(r.name.split(',')[0])}</div></div>`).join('')}</div></details>

      ${t.episodes.map((e) => {
        const done = [...e.shots.flatMap((s) => [s.frame, ...s.clips, ...s.voices]), ...e.finals].filter((x) => x.status !== 'none');
        return `<details class="card files" ${open.has(e.n) ? 'open' : ''} data-key="${e.n}">
        <summary><b>${e.folder}</b> <span class="muted">· ${esc(e.title || 'not written yet')}</span><span class="grow"></span>
          ${e.written ? `${done.filter((x) => x.status === 'done').length}/${done.length} files${done.some((x) => x.status === 'making') ? ` · <span class="st making">${ic('dot')}making</span>` : ''}${done.some((x) => x.status === 'failed') ? ` · <span class="st failed">${ic('x')}failed</span>` : ''}` : ''}</summary>
        ${e.written ? `
        <div class="row" style="margin:6px 0 10px"><span class="grow small muted">Finished episodes</span><button class="ghost small" data-reveal="${e.folder}">${ic('folder')} Open folder</button></div>
        <div class="finalrow">${e.finals.map((f) => `<div class="final">${f.status === 'done' ? `<button class="thumb vid wide" data-zoom-video="${url(f)}" data-caption="${e.name} ${esc(META.languages[f.lang])}" aria-label="Play">${ic('play')}</button>` : `<div class="thumb wide empty">${statusBadge(f)}</div>`}<div class="small">${esc(META.languages[f.lang])} <span class="muted">(${MODE_LABEL[f.mode].toLowerCase()})</span></div></div>`).join('')}</div>
        <table class="filetable"><thead><tr><th>Shot</th><th>Start frame <span class="muted">images/</span></th>${t.sets.map((x) => `<th>${esc(x)}</th>`).join('')}${t.voiceLangs.map((l) => `<th>Voice ${l} <span class="muted">voice/${l}/</span></th>`).join('')}</tr></thead>
        <tbody>${e.shots.map((s) => `<tr><td><b>${s.id}</b><div class="small muted">${s.seconds}s · ${s.characters.map(esc).join(', ')}</div></td>
          ${cell(s.frame, 'image', `${e.name} ${s.id} start frame`)}${s.clips.map((c, k) => cell(c, 'video', `${e.name} ${s.id} ${t.sets[k]}`)).join('')}${s.voices.map((v) => (v.status === 'none' ? '<td class="muted small">no lines</td>' : cell(v, 'voice'))).join('')}</tr>`).join('')}</tbody></table>` : `<p class="muted">Not written yet. <a href="#/p/${P.id}/episodes/${e.n}">Write it</a></p>`}
      </details>`;
      }).join('')}`;
    for (const d of qsa('details[data-key]', el)) {
      d.ontoggle = () => {
        const k = d.dataset.key === 'refs' ? 'refs' : Number(d.dataset.key);
        if (d.open) open.add(k);
        else open.delete(k);
        current.filesOpen = [...open];
      };
    }
    on('[data-reveal]', 'click', (ev) => api(`/api/projects/${P.id}/reveal`, { method: 'POST', body: { path: ev.currentTarget.dataset.reveal } }).catch((err) => toast(err.message, 'bad')), el);
    on('[data-play]', 'click', (ev) => {
      const list = ev.currentTarget.dataset.play.split('|');
      const a = new Audio(list[0]);
      let i = 0;
      a.onended = () => ++i < list.length && ((a.src = list[i]), a.play());
      a.play();
    }, el);
  };
  draw(await api(`/api/projects/${P.id}/files`));
  current.live = async () => {
    if (qs('.lightbox')) return; // don't redraw under an open preview
    draw(await api(`/api/projects/${P.id}/files`));
  };
}

// ---- characters
async function tabCharacters(el, P) {
  if (!P.hasBible) {
    el.innerHTML = `<div class="empty">Write the story first: the cast comes from it. <a href="#/p/${P.id}/story">Go to Story</a></div>`;
    return;
  }
  const data = await api(`/api/projects/${P.id}/characters`);
  let list = data.characters;
  let refs = {};
  const loadRefs = async () => {
    const t = await api(`/api/projects/${P.id}/files`);
    refs = Object.fromEntries(t.refs.map((r) => [r.id, r]));
  };
  await loadRefs().catch(() => {});
  const refHtml = (c) => `<div class="ref ${refs[c.id]?.status || 'pending'}" data-cid="${esc(c.id)}"
      ${refs[c.id]?.file ? `style="background-image:url('${fileUrl(P.id, refs[c.id].file)}?v=${refs[c.id].v}')" data-zoom="${fileUrl(P.id, refs[c.id].file)}?v=${refs[c.id].v}" data-caption="${esc(c.name)}: character sheet" title="Click to enlarge"` : ''}>
      ${refs[c.id]?.file ? '<span class="zoom">⤢</span>' : statusBadge(refs[c.id] || { status: 'pending' }, 'Sheet made at Generate')}</div>`;
  // While a run is making character sheets, swap in each picture as soon as it is saved.
  current.live = async () => {
    await loadRefs();
    for (const box of qsa('.ref[data-cid]', el)) {
      const c = list.find((x) => x.id === box.dataset.cid);
      if (c) box.outerHTML = refHtml(c);
    }
  };
  const busyWrite = P.jobs.some((j) => j.type === 'write' && j.status === 'running');
  const draw = () => {
    el.innerHTML = `
      ${list.length ? `<div class="card">${askBox('ask-chars', 'e.g. "make Rohan older, grey at the temples" or "add a younger brother"')}</div>`
        : `<div class="card"><h2>No characters yet</h2><p class="muted">Claude reads the story and creates the cast with fixed looks (so faces stay the same in every shot) and voices.</p>
          <div class="row"><button id="mk" ${busyWrite ? 'disabled' : ''}>Claude: create the characters</button><button class="ghost" id="add0">Add one myself</button></div></div>`}
      <div class="chars">${list.map((c, i) => `
        <div class="card char">
          ${refHtml(c)}
          <div>
            <div class="grid2"><div class="field"><label>Id</label><input data-c="id" data-i="${i}" value="${esc(c.id)}"></div><div class="field"><label>Voice</label><select data-c="voice" data-i="${i}">${META.voices.map((v) => `<option ${v === c.voice ? 'selected' : ''}>${v}</option>`).join('')}</select></div></div>
            <div class="field"><label>Name</label><input data-c="name" data-i="${i}" value="${esc(c.name)}"></div>
            <div class="field"><label>Role</label><input data-c="role" data-i="${i}" value="${esc(c.role)}"></div>
            <div class="field"><label>Personality</label><input data-c="personality" data-i="${i}" value="${esc(c.personality)}"></div>
            <div class="field"><label>Look (fixed; used word for word in every image)</label><textarea data-c="look" data-i="${i}" rows="4">${esc(c.look)}</textarea></div>
            <button class="danger small" data-del="${i}">Remove</button>
          </div>
        </div>`).join('')}</div>
      ${list.length ? `<div class="row end" style="margin-top:16px"><button class="ghost" id="add">+ Add character</button><button id="save">Save characters</button></div>` : ''}`;
    const sync = () => {
      qsa('[data-c]', el).forEach((inp) => (list[inp.dataset.i][inp.dataset.c] = inp.value));
    };
    el.oninput = () => {
      current.dirty = true;
      sync();
    };
    on('[data-del]', 'click', (e) => {
      sync();
      list.splice(Number(e.currentTarget.dataset.del), 1);
      current.dirty = true;
      draw();
    }, el);
    const add = () => {
      sync();
      list.push({ id: `char${list.length + 1}`, name: '', role: '', personality: '', look: '', voice: 'Kore' });
      draw();
    };
    if (qs('#add', el)) qs('#add', el).onclick = add;
    if (qs('#add0', el)) qs('#add0', el).onclick = add;
    if (qs('#mk', el)) qs('#mk', el).onclick = (e) => startWrite(P, { what: 'characters' }, e.currentTarget);
    if (qs('#ask-chars-go', el)) {
      qs('#ask-chars-go', el).onclick = (e) => {
        const v = qs('#ask-chars').value.trim();
        if (!v) return toast('Type what Claude should change.');
        current.dirty = false;
        startWrite(P, { what: 'characters', instruction: v }, e.currentTarget);
      };
    }
    if (qs('#save', el)) {
      qs('#save', el).onclick = (e) =>
        busy(e.currentTarget, async () => {
          sync();
          await api(`/api/projects/${P.id}/characters`, { method: 'PUT', body: { characters: list } });
          current.dirty = false;
          toast('Characters saved.', 'good');
        });
    }
  };
  draw();
}

// ---- episodes list
// ---- script review (free checks + Claude), shown before anything is paid for
const SEV_ORDER = { high: 0, medium: 1, low: 2 };
const AREA_LABEL = { hook: 'Hook', cliffhanger: 'Cliffhanger', continuity: 'Continuity', dialogue: 'Dialogue', translation: 'Translation', filmable: 'Filmable', visual: 'Picture', pacing: 'Pacing' };
function reviewPill(r) {
  if (!r) return '';
  if (r.state === 'good') return `<span class="pill good" title="Claude review">${r.score}/10</span>`;
  if (r.state === 'fix') return `<span class="pill bad" title="Claude review found things to fix">${r.score}/10 · fix${r.high ? ` ${r.high}` : ''}</span>`;
  if (r.state === 'old') return '<span class="pill warn" title="The episode changed after the review">review old</span>';
  return `<span class="pill" title="Not reviewed by Claude yet">${r.high ? `${r.high} serious` : 'not reviewed'}</span>`;
}
const needsReview = (e) => e.written && e.review && ['none', 'old'].includes(e.review.state);
async function startReview(P, episodes, btn, force = false) {
  await busy(btn, async () => {
    await api(`/api/projects/${P.id}/review`, { method: 'POST', body: { episodes, force } });
    toast('Claude is reviewing. This uses your Claude plan, not Google money.');
    render();
  });
}

function reviewCard(P, n, review, busyWrite) {
  const c = review.claude;
  const fresh = !!c?.fresh;
  const issues = [...review.rules, ...(fresh ? c.claude.issues : [])].sort((a, b) => SEV_ORDER[a.severity] - SEV_ORDER[b.severity]);
  const check = (label, x) => `<div class="rcheck ${x.ok ? 'ok' : 'no'}">${ic(x.ok ? 'check' : 'alert')}<div><b>${label}</b><div class="small muted">${esc(x.note)}</div></div></div>`;
  const head = !c
    ? `<p class="muted" style="margin:0">Claude checks the hook, the cliffhanger, continuity with the episodes around it, and the dialogue in every language before you pay Google. It runs on your Claude plan.</p>`
    : `${fresh ? '' : `<div class="warnbox" style="margin-bottom:12px">${ic('alert')}<span>The episode changed after this review (${esc(agoText(Date.now() - Date.parse(c.at)))}). Review it again to check the new version.</span></div>`}
      <div class="rhead ${fresh ? '' : 'stale'}"><div class="rscore ${c.claude.score >= 7 ? 'good' : 'bad'}">${c.claude.score}<small>/10</small></div><p style="margin:0">${esc(c.claude.summary)}</p></div>
      <div class="rchecks ${fresh ? '' : 'stale'}">${check('Hook (first 3 seconds)', c.claude.hook)}${check('Cliffhanger', c.claude.cliffhanger)}${check('Continuity', c.claude.continuity)}</div>`;
  return `<div class="card review" id="review">
    <div class="row" style="margin-bottom:12px"><h3 class="grow" style="margin:0">Script review</h3>
      <button class="${c ? 'ghost small' : 'small'}" id="rv-go" ${busyWrite ? 'disabled' : ''}>${c ? 'Review again' : 'Review with Claude'}</button></div>
    ${head}
    ${issues.length ? `<div class="rissues">${issues.map((i, k) => `<label class="rissue sev-${i.severity}">
        <input type="checkbox" class="rv-pick" data-k="${k}" ${i.severity !== 'low' ? 'checked' : ''}>
        <span class="rsev">${esc(i.severity)}</span>
        <div class="grow"><div><b>${esc(i.shot === 'episode' ? 'Whole episode' : i.shot)}</b> · ${esc(AREA_LABEL[i.area] || i.area)}${i.source === 'rules' ? ' <span class="muted small">(auto check)</span>' : ''}</div>
          <div>${esc(i.problem)}</div>${i.fix ? `<div class="small muted">Fix: ${esc(i.fix)}</div>` : ''}</div></label>`).join('')}</div>
      <div class="row" style="margin-top:12px"><button id="rv-fix" ${busyWrite ? 'disabled' : ''}>Fix ticked notes with Claude</button><span class="small muted">Claude rewrites only what the notes say. Check the result, then review again.</span></div>`
    : c && fresh ? '<p class="small" style="margin:12px 0 0;color:var(--good)">No problems found. Ready to film.</p>' : review.rules.length ? '' : '<p class="small muted" style="margin:10px 0 0">Automatic checks found nothing.</p>'}
  </div>`;
}

function bindReview(el, P, n, review) {
  const c = review.claude;
  const issues = [...review.rules, ...(c?.fresh ? c.claude.issues : [])].sort((a, b) => SEV_ORDER[a.severity] - SEV_ORDER[b.severity]);
  const go = qs('#rv-go', el);
  if (go) go.onclick = () => startReview(P, [n], go, true);
  const fix = qs('#rv-fix', el);
  if (fix) {
    fix.onclick = () =>
      busy(fix, async () => {
        const picks = qsa('.rv-pick:checked', el).map((x) => issues[Number(x.dataset.k)]);
        if (!picks.length) throw new Error('Tick at least one note to fix.');
        await api(`/api/projects/${P.id}/episodes/${n}/fix`, { method: 'POST', body: { issues: picks } });
        toast('Claude is fixing the episode. This page updates when it is done.');
        render();
      });
  }
}

function tabEpisodes(el, P) {
  const langs = P.options.languages;
  const busyWrite = P.jobs.some((j) => j.type === 'write' && j.status === 'running');
  const unwritten = P.episodes.filter((e) => !e.written);
  el.innerHTML = `
    <div class="row" style="margin-bottom:14px">
      <span class="grow muted">${P.episodes.length - unwritten.length} of ${P.episodes.length} written. Click an episode to read, edit or ask Claude to change it.</span>
      ${P.episodes.some(needsReview) ? `<button class="ghost" id="review-all" ${busyWrite ? 'disabled' : ''} title="Uses your Claude plan, not Google money">Claude: review ${P.episodes.filter(needsReview).length}</button>` : ''}
      ${unwritten.length ? `<button id="write-rest" ${busyWrite || !P.characters.length ? 'disabled' : ''}>Claude: write ${unwritten.length === 1 ? 'the last one' : `all ${unwritten.length} remaining`}</button>` : ''}
    </div>
    ${!P.characters.length ? `<div class="warnbox" style="margin-bottom:14px">Create the characters before writing episodes. <a href="#/p/${P.id}/characters">Characters</a></div>` : ''}
    <div class="card" style="padding:6px 8px"><table>
      <thead><tr><th>#</th><th>Title</th><th class="num">Shots</th><th class="num">Length</th><th class="num">Frames</th>${langs.map((l) => `<th class="num">Clips ${l}</th>`).join('')}<th>Review</th><th>Finished</th></tr></thead>
      <tbody>${P.episodes.map((e) => `<tr class="click" data-go="${e.n}">
        <td>${e.name}</td><td>${e.title ? esc(e.title) : '<span class="muted">—</span>'} ${e.written ? '' : '<span class="pill">not written</span>'}</td>
        <td class="num">${e.shots || ''}</td><td class="num">${e.seconds ? `${e.seconds}s` : ''}</td><td class="num">${e.written ? `${e.images}/${e.shots}` : ''}</td>
        ${langs.map((l) => `<td class="num">${e.written ? `${e.clips[l]}/${e.shots}` : ''}</td>`).join('')}
        <td>${reviewPill(e.review)}</td>
        <td>${langs.map((l) => (e.finals[l] ? `<span class="pill good">${l}</span>` : '')).join(' ')}</td></tr>`).join('')}</tbody>
    </table></div>`;
  on('[data-go]', 'click', (e) => (location.hash = `#/p/${P.id}/episodes/${e.currentTarget.dataset.go}`), el);
  const b = qs('#write-rest', el);
  if (b) b.onclick = () => startWrite(P, { what: 'rest' }, b);
  const rv = qs('#review-all', el);
  if (rv) rv.onclick = () => startReview(P, P.episodes.filter(needsReview).map((e) => e.n), rv);
}

// ---- one episode
async function tabEpisode(el, P, n) {
  const { episode: ep, warnings, review } = await api(`/api/projects/${P.id}/episodes/${n}`);
  const row = P.episodes[n - 1];
  const o = P.options;
  const beat = P.outline.find((x) => x.episode === n);
  const busyWrite = P.jobs.some((j) => j.type === 'write' && j.status === 'running');
  const nav = `<div class="row" style="margin-bottom:14px"><a href="#/p/${P.id}/episodes">← All episodes</a><span class="grow"></span>
    ${n > 1 ? `<a href="#/p/${P.id}/episodes/${n - 1}">‹ ${ep2(n - 1)}</a>` : ''}${n < o.episode_count ? `<a href="#/p/${P.id}/episodes/${n + 1}">${ep2(n + 1)} ›</a>` : ''}</div>`;
  if (!ep?.shots?.length && !current.manualEp) {
    el.innerHTML = `${nav}<div class="card"><h2>${ep2(n)}${beat ? ` · ${esc(beat.title)}` : ''}</h2><p class="muted">${esc(beat?.beat || 'No outline for this episode.')}</p>
      <div class="field"><label>Extra direction (optional)</label><input id="dir" placeholder="e.g. open on the phone call, end with the slap"></div>
      <div class="row"><button id="w" ${busyWrite || !P.characters.length ? 'disabled' : ''}>Claude: write this episode</button><button class="ghost" id="manual">Write it myself</button></div>
      ${!P.characters.length ? '<p class="small muted" style="margin-top:8px">Create the characters first.</p>' : ''}</div>`;
    qs('#w').onclick = (e) => startWrite(P, { what: 'episode', n, instruction: qs('#dir').value }, e.currentTarget);
    qs('#manual').onclick = () => {
      current.manualEp = true;
      tabEpisode(el, P, n);
    };
    return;
  }
  const template = ep?.shots?.length ? ep : {
    title: beat?.title || '', summary: beat?.beat || '',
    shots: [{ id: 'S01', duration: 8, characters: [P.characters[0]?.id || ''], image_prompt: '', video_prompt: '',
      dialogue: [{ speaker: P.characters[0]?.id || '', emotion: '', text: Object.fromEntries(o.languages.map((l) => [l, ''])) }] }],
  };
  const clipDir = (l) => (P.modes[l] === 'speak' ? `clips_speak_${l}` : P.modes[l] === 'dub' ? `clips_speak_${P.dubSource}` : 'clips');
  const clipFor = (sid) => {
    const l = o.languages.find((x) => row.clips[x]);
    return l ? `episodes/${ep2(n)}/${clipDir(l)}/${sid}.mp4` : null;
  };
  const showJson = current.manualEp || !ep?.shots?.length;
  el.innerHTML = `${nav}
    <div class="card"><div class="row"><div class="grow"><h2 style="margin-bottom:4px">${ep2(n)} · ${esc(template.title)}</h2><p class="muted" style="margin:0">${esc(template.summary)}</p></div>
      <span class="pill">${template.shots.reduce((a, s) => a + Number(s.duration || 0), 0)}s · ${template.shots.length} shots</span>
      <button class="ghost small" id="json">${showJson ? 'Show shots' : 'Edit JSON'}</button>
      <a class="btn small" href="#/p/${P.id}/generate?ep=${n}">Generate</a></div>
    </div>
    ${ep?.shots?.length ? reviewCard(P, n, review, busyWrite) : warnings.length ? `<div class="warnbox" style="margin-bottom:16px">${warnings.map(esc).join('<br>')}</div>` : ''}
    ${ep?.shots?.length ? `<div class="card">${askBox('ask-ep', 'e.g. "make the ending colder", "shorter lines in S03", "add a close-up of the ring"')}</div>` : ''}
    ${Object.values(row.finals).some(Boolean) ? `<div class="card"><h3>Finished</h3><div class="finals">${Object.entries(row.finals).filter(([, f]) => f).map(([l, f]) => `<div><video controls preload="metadata" src="${fileUrl(P.id, f)}"></video><div class="small muted">${esc(META.languages[l])}</div></div>`).join('')}</div></div>` : ''}
    <div id="ep-body"></div>`;
  if (ep?.shots?.length) bindReview(el, P, n, review);
  const body = qs('#ep-body', el);
  const drawShots = () => {
    body.innerHTML = `<div class="shots">${template.shots.map((s) => {
      const clip = clipFor(s.id);
      const img = row.images && `episodes/${ep2(n)}/images/${s.id}.png`;
      return `<div class="shot">
        <div class="media" ${!clip && img ? `style="background-image:url('${fileUrl(P.id, img)}')"` : ''}>${clip ? `<video controls preload="none" poster="${img ? fileUrl(P.id, img) : ''}" src="${fileUrl(P.id, clip)}"></video>` : img ? '' : 'no frame yet'}</div>
        <div>
          <div class="meta"><b>${esc(s.id)}</b><span class="pill">${esc(s.duration)}s</span>${(s.characters || []).map((c) => `<span class="pill">${esc(c)}</span>`).join('')}</div>
          <div class="lbl">Image</div><div class="small">${esc(s.image_prompt)}</div>
          <div class="lbl">Motion</div><div class="small">${esc(s.video_prompt)}</div>
          ${(s.dialogue || []).length ? `<div class="lbl">Dialogue</div>${s.dialogue.map((l) => o.languages.map((lang) => `<div class="line small"><b>${esc(l.speaker)}</b> <span class="muted">[${lang}${l.emotion ? `, ${esc(l.emotion)}` : ''}]</span> ${esc(l.text?.[lang])}</div>`).join('')).join('')}` : ''}
        </div></div>`;
    }).join('')}</div>`;
  };
  const drawJson = () => {
    body.innerHTML = `<div class="card"><p class="muted small">Shot durations must be 4, 6 or 8. Every dialogue line needs text in: ${o.languages.join(', ')}. Character ids: ${P.characters.map((c) => c.id).join(', ') || '(none yet)'}.</p>
      <textarea id="ep-json" class="code">${esc(JSON.stringify(template, null, 2))}</textarea>
      <div class="row end" style="margin-top:10px"><button id="save-ep">Save episode</button></div></div>`;
    qs('#ep-json').oninput = () => (current.dirty = true);
    qs('#save-ep').onclick = (e) =>
      busy(e.currentTarget, async () => {
        let data;
        try {
          data = JSON.parse(qs('#ep-json').value);
        } catch (err) {
          throw new Error(`Not valid JSON: ${err.message}`);
        }
        const r = await api(`/api/projects/${P.id}/episodes/${n}`, { method: 'PUT', body: data });
        current.dirty = false;
        current.manualEp = false;
        toast(`Saved.${r.warnings.length ? ` Note: ${r.warnings[0]}` : ''}`, 'good');
        render();
      });
  };
  let jsonMode = showJson;
  (jsonMode ? drawJson : drawShots)();
  qs('#json').onclick = (e) => {
    jsonMode = !jsonMode;
    e.currentTarget.textContent = jsonMode ? 'Show shots' : 'Edit JSON';
    (jsonMode ? drawJson : drawShots)();
  };
  const ask = qs('#ask-ep-go');
  if (ask) {
    ask.onclick = (e) => {
      const v = qs('#ask-ep').value.trim();
      if (!v) return toast('Type what Claude should change.');
      startWrite(P, { what: 'episode', n, instruction: v }, e.currentTarget);
    };
  }
}

// ---- generate (estimate, then approve)
function reviewNotice(reviews = []) {
  const name = (r) => `<a href="#/p/${current.pid}/episodes/${r.n}">${ep2(r.n)}</a>`;
  const not = reviews.filter((r) => r.state === 'none');
  const old = reviews.filter((r) => r.state === 'old');
  const fix = reviews.filter((r) => r.state === 'fix');
  if (!reviews.length) return '';
  if (!not.length && !old.length && !fix.length) {
    return `<div class="goodnote">${ic('check')}<span>Script review passed for ${reviews.length === 1 ? 'this episode' : `all ${reviews.length} episodes`}.</span></div>`;
  }
  const parts = [];
  if (not.length) parts.push(`not reviewed: ${not.map(name).join(', ')}`);
  if (old.length) parts.push(`changed since the review: ${old.map(name).join(', ')}`);
  if (fix.length) parts.push(`notes to fix: ${fix.map((r) => `${name(r)} (${r.score}/10${r.high ? `, ${r.high} serious` : ''})`).join(', ')}`);
  const said = parts.join('; ');
  return `<div class="warnbox" style="margin-top:12px">${ic('alert')}<div><b>Check the script before paying.</b> ${said[0].toUpperCase()}${said.slice(1)}.
    ${not.length || old.length ? `<div style="margin-top:8px"><button class="small" id="rv-first">Review with Claude first</button> <span class="small muted">Uses your Claude plan, not Google money.</span></div>` : ''}</div></div>`;
}

async function tabGenerate(el, P) {
  const settings = await api('/api/settings');
  const pre = Number(new URLSearchParams(location.hash.split('?')[1] || '').get('ep'));
  const written = P.episodes.filter((e) => e.written);
  const gen = P.jobs.find((j) => j.type === 'generate' && j.status === 'running');
  const isDone = (e) => Object.values(e.finals).every(Boolean);
  if (!settings.vertex_project) {
    el.innerHTML = `<div class="warnbox">Connect Google first: sign in and pick your Google Cloud project in <a href="#/settings">Settings</a>.</div>`;
    return;
  }
  if (!written.length) {
    el.innerHTML = `<div class="empty">No episodes are written yet. <a href="#/p/${P.id}/episodes">Write episodes</a></div>`;
    return;
  }
  el.innerHTML = `
    ${gen ? jobCard(gen) : ''}
    <div class="grid2">
      <div class="card">
        <div class="row" style="margin-bottom:10px"><h2 class="grow" style="margin:0">Episodes</h2>
          <button class="ghost small" id="sel-todo">Unfinished</button><button class="ghost small" id="sel-all">All</button><button class="ghost small" id="sel-none">None</button></div>
        <div style="max-height:420px;overflow:auto">${written.map((e) => `
          <label class="row" style="padding:6px 0;border-bottom:1px solid var(--line);cursor:pointer">
            <input type="checkbox" class="ep" value="${e.n}" style="width:auto" ${pre ? (pre === e.n ? 'checked' : '') : !isDone(e) && e.n === written.find((x) => !isDone(x))?.n ? 'checked' : ''}>
            <span class="grow">${e.name} · ${esc(e.title)}</span>
            ${isDone(e) ? '<span class="pill good">finished</span>' : e.images ? '<span class="pill warn">partly made</span>' : ''}
          </label>`).join('')}</div>
        <p class="small muted" style="margin-top:10px">Files that already exist are never paid for again. Google project: <b>${esc(settings.vertex_project)}</b></p>
        <button id="est" ${gen ? 'disabled' : ''}>Get exact cost</button>
      </div>
      <div class="card" id="quote"><h2>Cost</h2><p class="muted">Pick episodes and press <b>Get exact cost</b>. Nothing is sent to Google until you approve.</p></div>
    </div>`;
  const setAll = (fn) => qsa('.ep', el).forEach((c) => (c.checked = fn(Number(c.value))));
  qs('#sel-all').onclick = () => setAll(() => true);
  qs('#sel-none').onclick = () => setAll(() => false);
  qs('#sel-todo').onclick = () => setAll((n) => !isDone(P.episodes[n - 1]));
  qs('#est').onclick = (e) =>
    busy(e.currentTarget, async () => {
      const episodes = qsa('.ep:checked', el).map((c) => Number(c.value));
      const q = await api(`/api/projects/${P.id}/estimate`, { method: 'POST', body: { episodes } });
      const left = q.budget_usd - q.spent_usd;
      qs('#quote').innerHTML = `
        <h2>Cost for ${q.episodes.length} episode${q.episodes.length > 1 ? 's' : ''}</h2>
        <div class="big-total">${money(q.total)}</div>
        <p class="muted small">Estimate from the prices in this project's config.json. Check Google's pricing page; actual billing comes from Google.</p>
        <table><tbody>${q.breakdown.map((b) => `<tr><td>${esc({ refs: 'Character sheets', image: 'Start frames', video: 'Video clips', voice: 'Voices' }[b.kind])}</td><td class="num">${b.count}</td><td class="num">${money(b.usd)}</td></tr>`).join('') || '<tr><td>Nothing to pay for: only assembly (free)</td></tr>'}
        <tr><td>Budget left now</td><td></td><td class="num">${money(left)}</td></tr>
        <tr><td><b>Budget left after this run</b></td><td></td><td class="num"><b>${money(left - q.total)}</b></td></tr>
        <tr><td class="muted">Project spent</td><td></td><td class="num muted">${money(q.spent_usd)} → ${money(q.spent_usd + q.total)}</td></tr></tbody></table>
        <p class="small muted" style="margin-top:8px">Generation uses Google only; your Claude plan is not touched. Your real Google balance and credits: <a href="#/usage">Usage</a>.</p>
        ${q.blocked.length ? `<div class="warnbox" style="margin-top:12px">${q.blocked.map(esc).join('<br>')}</div>` : ''}
        ${(q.warnings || []).map((w) => `<div class="warnbox" style="margin-top:12px">${ic('alert')}<span>${esc(w)}</span></div>`).join('')}
        ${reviewNotice(q.reviews)}
        ${q.over_budget ? `<div class="errbox" style="margin-top:12px">This is more than the budget left. Raise the budget in <a href="#/p/${P.id}/options">Options</a> or pick fewer episodes.</div>` : ''}
        <div class="row" style="margin-top:14px"><button id="approve" ${q.over_budget ? 'disabled' : ''}>${q.total > 0 ? `Approve and spend ${money(q.total)}` : 'Assemble (free)'}</button><span class="small muted">${q.items.length} paid steps, ${settings.max_parallel} at a time</span></div>`;
      const rvb = qs('#rv-first');
      if (rvb) rvb.onclick = () => startReview(P, q.reviews.filter((r) => ['none', 'old'].includes(r.state)).map((r) => r.n), rvb);
      qs('#approve').onclick = (ev) =>
        busy(ev.currentTarget, async () => {
          await api(`/api/projects/${P.id}/generate`, { method: 'POST', body: { token: q.token } });
          toast('Generation started. You will be notified when it finishes.', 'good');
          location.hash = `#/p/${P.id}/activity`;
        });
    });
}

// ---- export: label on every episode + all episodes joined into one video
const POSITION_LABEL = { 'top-left': 'Top left', 'top-center': 'Top centre', 'top-right': 'Top right', 'bottom-left': 'Bottom left', 'bottom-center': 'Bottom centre', 'bottom-right': 'Bottom right', custom: 'Custom (X / Y, or drag in the preview)' };

/** Load an image; an SVG without width/height gets them from its viewBox so it draws at a known size. */
function loadImage(src) {
  if (src.startsWith('data:image/svg+xml')) {
    try {
      const b64 = src.split(',')[1];
      const doc = new DOMParser().parseFromString(decodeURIComponent(escape(atob(b64))), 'image/svg+xml');
      const svg = doc.documentElement;
      if (svg.nodeName === 'svg') {
        const vb = (svg.getAttribute('viewBox') || '').split(/[\s,]+/).map(Number);
        const w = parseFloat(svg.getAttribute('width')) || vb[2] || 512;
        const h = parseFloat(svg.getAttribute('height')) || vb[3] || 512;
        const k = 1024 / Math.max(w, h);
        if (!svg.getAttribute('viewBox')) svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
        svg.setAttribute('width', Math.round(w * k));
        svg.setAttribute('height', Math.round(h * k));
        src = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(new XMLSerializer().serializeToString(svg))))}`;
      }
    } catch {
      // draw it as it is
    }
  }
  return new Promise((ok, fail) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = () => fail(new Error('This image could not be read. Try a PNG.'));
    img.src = src;
  });
}

/** Draw the label (logo + name) on a transparent canvas, tall enough to stay sharp when scaled onto 1080p video. */
async function drawLabel({ logo, text, backdrop }) {
  const H = 240;
  const font = (px) => `600 ${px}px "Hanken Grotesk", "Kohinoor Devanagari", "Noto Sans Devanagari", system-ui, sans-serif`;
  const pad = backdrop ? Math.round(H * 0.17) : 12;
  const inner = H - 2 * pad;
  const fontPx = Math.round(inner * (logo ? 0.4 : 0.52));
  if (text) await document.fonts.load(font(fontPx), text).catch(() => {});
  const c = document.createElement('canvas');
  const x = c.getContext('2d');
  x.font = font(fontPx);
  const textW = text ? Math.ceil(x.measureText(text).width) : 0;
  const logoH = inner;
  const logoW = logo ? Math.min(Math.round((logo.naturalWidth / logo.naturalHeight) * logoH), logoH * 3) : 0;
  const gap = logo && text ? Math.round(H * 0.11) : 0;
  const padX = backdrop ? Math.round(pad * (text ? 1.4 : 1)) : 12;
  c.width = Math.min(4000, padX * 2 + logoW + gap + textW);
  c.height = H;
  if (backdrop) {
    x.fillStyle = 'rgba(12, 10, 8, 0.58)';
    x.beginPath();
    x.roundRect(0, 0, c.width, H, Math.round(H * (text ? 0.5 : 0.22)));
    x.fill();
  }
  if (logo) {
    if (!backdrop) Object.assign(x, { shadowColor: 'rgba(0,0,0,.55)', shadowBlur: 10 });
    x.drawImage(logo, padX, pad, logoW, logoH);
  }
  if (text) {
    x.font = font(fontPx);
    x.fillStyle = '#fff';
    x.textBaseline = 'middle';
    Object.assign(x, backdrop ? { shadowBlur: 0, shadowColor: 'transparent' } : { shadowColor: 'rgba(0,0,0,.7)', shadowBlur: 12 });
    x.fillText(text, padX + logoW + gap, H / 2 + fontPx * 0.04);
  }
  return c;
}

/** Same placement as the server (export.js labelBox), as fractions of the frame, for the preview. */
/** Same placement as the server (export.js labelBox), as % of the frame, for the preview. */
function labelBoxFrac(b, lw, lh) {
  const W = 720;
  const Hh = 1280;
  const m = W * 0.045;
  let h = (W * b.size) / 100;
  let w = (lw * h) / lh;
  if (w > W - 2 * m) {
    w = W - 2 * m;
    h = (lh * w) / lw;
  }
  let x;
  let y;
  if (b.position === 'custom') {
    x = Math.min(Math.max(0, (W * b.x) / 100), W - w);
    y = Math.min(Math.max(0, (Hh * b.y) / 100), Hh - h);
  } else {
    const [v, hz] = b.position.split('-');
    x = hz === 'left' ? m : hz === 'right' ? W - w - m : (W - w) / 2;
    y = v === 'top' ? m * 1.6 : Hh - h - m * 1.6;
  }
  return { left: (100 * x) / W, top: (100 * y) / Hh, width: (100 * w) / W, height: (100 * h) / Hh };
}

const labelText = (text, e) => text.replaceAll('{ep}', String(e.n)).replaceAll('{title}', e.title || '').trim();

async function tabExport(el, P) {
  const X = await api(`/api/projects/${P.id}/export`);
  const b = X.branding;
  const st = { logoSrc: X.logo?.data || null, logoName: X.logo?.name || '', logoChanged: false };
  const firstFinal = X.langs.flatMap((l) => l.episodes)[0]?.final;
  const job = P.jobs.find((j) => ['export', 'generate'].includes(j.type) && j.status === 'running');
  el.innerHTML = `
    ${job ? jobCard(job) : ''}
    <div class="grid2 export">
      <form class="card" id="brand">
        <h2>Label</h2>
        <p class="muted small" style="margin-top:0">Your logo and a name, placed on the episodes you choose below. Made on this computer: free, nothing goes to Google.</p>
        <div class="field"><label>Logo <span class="muted">PNG, JPG, WebP or SVG</span></label>
          <div class="row"><label class="btn ghost small" style="cursor:pointer">${ic('plus')} <span id="logo-name">${st.logoName ? esc(st.logoName) : 'Choose image'}</span>
            <input type="file" id="logo" accept="image/png,image/jpeg,image/webp,image/svg+xml,.svg" hidden></label>
            <button type="button" class="ghost small" id="logo-rm" ${st.logoSrc ? '' : 'hidden'}>${ic('trash')} Remove</button></div></div>
        <div class="field"><label>Name</label><input name="text" maxlength="80" value="${esc(b.text || (b.logo ? '' : P.title))}" placeholder="${esc(P.title)}">
          <div class="small muted" style="margin-top:4px">Add <code>{ep}</code> for the episode number or <code>{title}</code> for its title, e.g. <i>${esc(P.title)} · Ep {ep}</i>.</div></div>
        <div class="field"><label>Position</label><select name="position">${Object.entries(POSITION_LABEL).map(([k, v]) => `<option value="${k}" ${b.position === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
        <div class="grid2 xy" style="gap:12px" ${b.position === 'custom' ? '' : 'hidden'}>
          <div class="field"><label>X <span class="muted">% from the left</span></label><input type="number" name="x" min="0" max="100" step="0.5" value="${b.x ?? 5}"></div>
          <div class="field"><label>Y <span class="muted">% from the top</span></label><input type="number" name="y" min="0" max="100" step="0.5" value="${b.y ?? 5}"></div>
        </div>
        <div class="grid2" style="gap:12px">
          <div class="field"><label>Size <span class="muted" id="size-v"></span></label><input type="range" name="size" min="4" max="25" step="0.5" value="${b.size}"></div>
          <div class="field"><label>Opacity <span class="muted" id="op-v"></span></label><input type="range" name="opacity" min="0.2" max="1" step="0.05" value="${b.opacity}"></div>
        </div>
        <label class="row small" style="gap:8px;cursor:pointer;margin-bottom:8px"><input type="checkbox" name="backdrop" style="width:auto" ${b.backdrop ? 'checked' : ''}> Dark backdrop behind the label (easier to read on bright scenes)</label>
        <label class="row small" style="gap:8px;cursor:pointer;margin-bottom:14px"><input type="checkbox" name="enabled" style="width:auto" ${b.enabled ? 'checked' : ''}> Also add it by itself after every Generate run</label>
        <div class="row"><button id="save-brand">Save label</button><span class="small muted" id="brand-note"></span></div>
      </form>
      <div class="card preview-card">
        <h2>Preview</h2>
        <div class="frame916" id="frame">${firstFinal ? `<video src="${fileUrl(P.id, firstFinal.file)}#t=2" muted preload="metadata"></video>` : '<div class="frame-empty">Episode 1 is not finished yet; showing a blank frame</div>'}
          <img id="label-prev" alt="Label preview" draggable="false" title="Drag to place it anywhere"></div>
        <p class="small muted" id="prev-note" style="margin-bottom:0"></p>
      </div>
    </div>
    <div class="card" id="eps"></div>
    <div class="card" id="joined"></div>`;

  // ---------------- label form + preview
  const form = qs('#brand');
  const prev = qs('#label-prev');
  const frame = qs('#frame');
  const read = () => ({
    enabled: form.enabled.checked,
    text: form.text.value.trim(),
    position: form.position.value,
    x: Number(form.x.value) || 0,
    y: Number(form.y.value) || 0,
    size: Number(form.size.value),
    opacity: Number(form.opacity.value),
    backdrop: form.backdrop.checked,
  });
  let logoImg = st.logoSrc ? await loadImage(st.logoSrc).catch(() => null) : null;
  const ep1 = P.episodes[0] || { n: 1, name: 'EP01', title: '' };
  let dims = null; // size of the last drawn label, for placing it without redrawing
  const place = () => {
    if (!dims) return;
    const s = read();
    const box = labelBoxFrac(s, dims.w, dims.h);
    Object.assign(prev.style, { left: `${box.left}%`, top: `${box.top}%`, width: `${box.width}%`, opacity: s.opacity });
    qs('.xy', el).hidden = s.position !== 'custom';
  };
  const redraw = async () => {
    const s = read();
    qs('#size-v').textContent = `${s.size}%`;
    qs('#op-v').textContent = `${Math.round(s.opacity * 100)}%`;
    const text = labelText(s.text, ep1);
    if (!logoImg && !text) {
      prev.hidden = true;
      dims = null;
      qs('#prev-note').textContent = 'Add a logo or a name to see the label.';
      return;
    }
    const c = await drawLabel({ logo: logoImg, text, backdrop: s.backdrop });
    dims = { w: c.width, h: c.height };
    prev.src = c.toDataURL('image/png');
    prev.hidden = false;
    place();
    qs('#prev-note').textContent = `${/\{(ep|title)\}/.test(s.text) ? `Shown for ${ep1.name}; each episode gets its own. ` : ''}Drag the label to place it anywhere.`;
  };
  const changed = () => {
    current.dirty = true;
    qs('#brand-note').textContent = 'Not saved yet';
  };
  form.addEventListener('input', (e) => {
    changed();
    if (['x', 'y', 'position', 'opacity'].includes(e.target.name)) place();
    else redraw();
  });
  // Drag the label in the preview: switches to Custom and fills in X and Y.
  prev.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    const r = frame.getBoundingClientRect();
    const p = prev.getBoundingClientRect();
    const grab = { x: e.clientX - p.left, y: e.clientY - p.top };
    prev.setPointerCapture(e.pointerId);
    prev.classList.add('dragging');
    const move = (ev) => {
      const x = ((ev.clientX - grab.x - r.left) / r.width) * 100;
      const y = ((ev.clientY - grab.y - r.top) / r.height) * 100;
      const maxX = 100 - (p.width / r.width) * 100;
      const maxY = 100 - (p.height / r.height) * 100;
      form.position.value = 'custom';
      form.x.value = Math.min(Math.max(0, x), maxX).toFixed(1);
      form.y.value = Math.min(Math.max(0, y), maxY).toFixed(1);
      place();
    };
    const up = () => {
      prev.removeEventListener('pointermove', move);
      prev.removeEventListener('pointerup', up);
      prev.classList.remove('dragging');
      changed();
    };
    prev.addEventListener('pointermove', move);
    prev.addEventListener('pointerup', up);
  });
  qs('#logo').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    if (f.size > 5 * 1024 * 1024) return toast('The logo must be under 5 MB.', 'bad');
    const data = await new Promise((ok) => {
      const r = new FileReader();
      r.onload = () => ok(r.result);
      r.readAsDataURL(f);
    });
    try {
      logoImg = await loadImage(data);
    } catch (err) {
      return toast(err.message, 'bad');
    }
    Object.assign(st, { logoSrc: data, logoName: f.name, logoChanged: true });
    qs('#logo-name').textContent = f.name;
    qs('#logo-rm').hidden = false;
    changed();
    redraw();
  };
  qs('#logo-rm').onclick = () => {
    logoImg = null;
    Object.assign(st, { logoSrc: null, logoName: '', logoChanged: true });
    qs('#logo-name').textContent = 'Choose image';
    qs('#logo-rm').hidden = true;
    qs('#logo').value = '';
    changed();
    redraw();
  };
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    busy(qs('#save-brand'), async () => {
      const s = read();
      const labels = {};
      if (logoImg || s.text) {
        const eps = /\{(ep|title)\}/.test(s.text) ? P.episodes.map((x) => [x.name, x]) : [['all', ep1]];
        for (const [k, x] of eps) labels[k] = (await drawLabel({ logo: logoImg, text: labelText(s.text, x), backdrop: s.backdrop })).toDataURL('image/png');
      }
      const body = { ...s, labels };
      if (st.logoChanged) body.logo = st.logoSrc ? { name: st.logoName, data: st.logoSrc } : null;
      await api(`/api/projects/${P.id}/branding`, { method: 'PUT', body });
      st.logoChanged = false;
      current.dirty = false;
      qs('#brand-note').textContent = 'Saved';
      toast('Label saved. Pick episodes below and press "Add label".', 'good');
      drawLists(await api(`/api/projects/${P.id}/export`));
    });
  });
  await redraw();

  // ---------------- videos: tick any video, then add a label or join; delete any one
  if (current.exportSel?.pid !== P.id) current.exportSel = { pid: P.id, picks: new Set() };
  const sel = current.exportSel;
  const drawLists = (x) => {
    const running = jobsRunning(P.id);
    const finished = [...new Set(x.langs.flatMap((l) => l.episodes.map((e) => e.n)))].sort((a, z) => a - z);
    const hasLabel = x.branding.hasLabel;
    const L = (l) => META.languages[l];
    // Drop ticks on videos that no longer exist.
    const exists = (k) => {
      const [lang, n, v] = k.split(':');
      const e = x.langs.find((q) => q.lang === lang)?.episodes.find((q) => q.n === Number(n));
      return !!e && (v === 'orig' || !!e.labelled);
    };
    for (const k of [...sel.picks]) if (!exists(k)) sel.picks.delete(k);
    const picks = [...sel.picks].map((k) => {
      const [lang, n, v] = k.split(':');
      return { lang, n: Number(n), v };
    });
    const origPicks = picks.filter((p) => p.v === 'orig');
    // Join check: per language, one version per episode and at least two videos.
    const byLang = {};
    for (const p of picks) (byLang[p.lang] ||= []).push(p);
    const clash = picks.find((p) => p.v === 'label' && sel.picks.has(`${p.lang}:${p.n}:orig`));
    const joinable = Object.values(byLang).some((xs) => xs.length >= 2);
    const joinPlan = Object.entries(byLang).map(([lang, xs]) => `<div><b>${esc(L(lang))}:</b> ${xs.sort((a, z) => a.n - z.n).map((p) => `${ep2(p.n)} <span class="muted">${p.v === 'label' ? 'with label' : 'original'}</span>`).join(' + ')}${xs.length < 2 ? ' <span class="muted">(needs 2 or more)</span>' : ''}</div>`).join('');

    const play = (f, cap) => `<button class="thumb vid" data-zoom-video="${fileUrl(P.id, f.file)}?v=${f.v}" data-caption="${esc(cap)}" title="Play" aria-label="Play ${esc(cap)}">${ic('play')}</button>`;
    const del = (f, what) => `<button type="button" class="ghost small icon-only" data-del="${esc(f.file)}" data-what="${esc(what)}" title="Delete" aria-label="Delete ${esc(what)}" ${running ? 'disabled' : ''}>${ic('trash')}</button>`;
    const cell = (lang, e, v) => {
      const f = v === 'orig' ? e.final : e.labelled;
      const cap = `${e.name} ${L(lang)} ${v === 'orig' ? 'original' : 'with label'}`;
      if (!f) return '<td class="small muted">no label yet</td>';
      const k = `${lang}:${e.n}:${v}`;
      return `<td><div class="vcell ${sel.picks.has(k) ? 'on' : ''}">
        <label class="tick" title="Tick to use this video"><input type="checkbox" class="pick" value="${k}" ${sel.picks.has(k) ? 'checked' : ''}><span>${ic('check')}</span></label>
        ${play(f, cap)}
        <div class="vmeta">${v === 'label' && !e.fresh ? '<span class="pill warn" title="Made before the label or the episode changed">old</span>' : ''}${del(f, cap)}</div></div></td>`;
    };
    qs('#eps').innerHTML = !finished.length ? `<h2>Videos</h2><div class="empty">No episode is finished yet. Make them on the <a href="#/p/${P.id}/generate">Generate</a> tab.</div>` : `
      <div class="row" style="margin-bottom:6px"><h2 class="grow" style="margin:0">Videos</h2>
        <span class="small muted">Tick:</span>
        <button class="ghost small" id="t-orig">All originals</button><button class="ghost small" id="t-label">All with label</button><button class="ghost small" id="t-none">None</button>
        <button class="ghost small" data-reveal="${esc(x.folder)}">${ic('folder')} Open exports folder</button></div>
      <p class="small muted" style="margin-top:0">Tick the videos you want, then add a label or join them below. Every tick is its own video, so you can join an original with a labelled one.</p>
      <table class="filetable extable"><thead><tr><th>Episode</th>${x.langs.map((l) => `<th>${esc(L(l.lang))} <span class="muted">original</span></th><th>${esc(L(l.lang))} <span class="muted">with label</span></th>`).join('')}</tr></thead>
      <tbody>${finished.map((n) => `<tr><td><b>${ep2(n)}</b><div class="small muted">${esc(P.episodes[n - 1]?.title || '')}</div></td>
        ${x.langs.map((l) => {
          const e = l.episodes.find((q) => q.n === n);
          return e ? cell(l.lang, e, 'orig') + cell(l.lang, e, 'label') : '<td class="small muted">not finished</td><td></td>';
        }).join('')}</tr>`).join('')}</tbody></table>
      <div class="grid2 exactions">
        <div class="exaction"><h3>${ic('pencil')} Add label</h3>
          <p class="small muted">Makes a <b>new copy</b> of each ticked original with the saved label (<span class="mono">EP01_en_label.mp4</span>). The original stays exactly as it is.</p>
          ${hasLabel ? '' : '<p class="small warnbox">Save a label above first.</p>'}
          <button id="do-label" ${!origPicks.length || !hasLabel || running ? 'disabled' : ''}>Make ${origPicks.length} labelled cop${origPicks.length === 1 ? 'y' : 'ies'}</button>
          ${picks.length > origPicks.length ? '<p class="small muted" style="margin-bottom:0">Ticked labelled videos are not changed by this.</p>' : ''}</div>
        <div class="exaction"><h3>${ic('clapper')} Join into one video</h3>
          <p class="small muted">Joins the ticked videos in episode order into one video per language, with joined subtitles. Original and labelled can be mixed.</p>
          ${picks.length ? `<div class="small joinplan">${joinPlan}</div>` : ''}
          ${clash ? `<p class="small errbox">${ep2(clash.n)} ${esc(L(clash.lang))}: tick the original <i>or</i> the labelled one, not both.</p>` : ''}
          <button id="do-join" ${!joinable || clash || running ? 'disabled' : ''}>Join ${picks.length} video${picks.length === 1 ? '' : 's'}</button></div>
      </div>`;
    const joined = x.langs.flatMap((l) => l.joined.map((j) => ({ ...j, lang: l.lang, total: l.total })));
    const kindPill = { label: 'with label', mixed: 'original + label', orig: 'original' };
    qs('#joined').innerHTML = `<h2>Joined videos</h2>${!joined.length ? '<p class="muted">None yet. Tick videos above and press <b>Join</b>.</p>' : `<div class="joinlist">${joined.map((j) => `
      <div class="joinitem">${play(j, j.name).replace('thumb vid', 'thumb vid wide')}
        <div class="grow"><b>${esc(L(j.lang))} · ${j.episodes.length === j.total ? 'full series' : j.episodes.map(ep2).join(', ')}</b>
          <div class="small muted mono">${esc(j.name)}</div>
          <div class="small muted">${j.episodes.length} episode${j.episodes.length > 1 ? 's' : ''} · ${j.mb} MB</div>
          <div class="row" style="gap:6px;margin-top:6px"><span class="pill">${kindPill[j.kind]}</span>${j.fresh ? '<span class="pill good">up to date</span>' : '<span class="pill warn" title="A video in it changed or was deleted since. Join again.">out of date</span>'}${del(j, `joined video ${j.name}`)}</div></div></div>`).join('')}</div>`}`;

    const root = qs('#eps');
    on('.pick', 'change', (e) => {
      const k = e.currentTarget.value;
      e.currentTarget.checked ? sel.picks.add(k) : sel.picks.delete(k);
      drawLists(x);
    }, root);
    if (qs('#t-orig')) {
      const tickAll = (v) => {
        sel.picks = new Set();
        for (const l of x.langs) for (const e of l.episodes) if (v === 'orig' || e.labelled) sel.picks.add(`${l.lang}:${e.n}:${v}`);
        drawLists(x);
      };
      qs('#t-orig').onclick = () => tickAll('orig');
      qs('#t-label').onclick = () => tickAll('label');
      qs('#t-none').onclick = () => ((sel.picks = new Set()), drawLists(x));
      const start = (action) => (ev) =>
        busy(ev.currentTarget, async () => {
          if (current.dirty && !confirm('You changed the label but did not save it. Continue with the saved label?')) return;
          const items = (action === 'label' ? origPicks : picks).map(({ n, lang, v }) => ({ n, lang, v }));
          await api(`/api/projects/${P.id}/export`, { method: 'POST', body: { action, items } });
          toast(action === 'label' ? 'Making labelled copies on this computer. This page updates when it is done.' : 'Joining on this computer. This page updates when it is done.', 'good');
          current.dirty = false;
          render();
        });
      qs('#do-label').onclick = start('label');
      qs('#do-join').onclick = start('join');
    }
    for (const box of [root, qs('#joined')]) {
      on('[data-del]', 'click', (ev) =>
        busy(ev.currentTarget, async () => {
          const { del: file, what } = ev.currentTarget.dataset;
          const original = /^episodes\//.test(file);
          const msg = original
            ? `Delete ${what}?\n\nThis is a finished episode. It goes to the Trash, so you can restore it. You can also make it again for free: Generate → pick the episode → Assemble (the paid clips and voices are kept).`
            : `Delete ${what}?\n\nIt goes to the Trash, so you can restore it. You can also make it again here for free.`;
          if (!confirm(msg)) return;
          const r = await api(`/api/projects/${P.id}/delete-video`, { method: 'POST', body: { file } });
          toast(`Deleted ${r.deleted} (moved to ${r.where}).`, 'good');
          drawLists(await api(`/api/projects/${P.id}/export`));
        }), box);
    }
    on('[data-reveal]', 'click', (ev) => api(`/api/projects/${P.id}/reveal`, { method: 'POST', body: { path: ev.currentTarget.dataset.reveal } }).catch((err) => toast(err.message, 'bad')), root);
  };
  drawLists(X);
  current.live = async () => {
    if (qs('.lightbox')) return;
    drawLists(await api(`/api/projects/${P.id}/export`));
  };
}

const jobsRunning = (pid) => [...jobsById.values()].some((j) => j.projectId === pid && ['export', 'generate'].includes(j.type) && j.status === 'running');

// ---- activity
async function tabActivity(el, P) {
  const jobs = await api(`/api/jobs?project=${encodeURIComponent(P.id)}`);
  if (!jobs.length) {
    el.innerHTML = '<div class="empty">Nothing has run yet.</div>';
    return;
  }
  const pick = current.logJob && jobs.find((j) => j.id === current.logJob) ? current.logJob : jobs[0].id;
  el.innerHTML = `<div class="grid2" style="grid-template-columns:340px 1fr">
    <div class="card" style="padding:6px 14px">${jobs.map((j) => `<div class="job click" data-job="${j.id}" style="cursor:pointer${j.id === pick ? ';background:var(--panel-2);margin:0 -14px;padding:12px 14px' : ''}">
      <div>${esc(j.title)}<div class="small muted">${new Date(j.started).toLocaleString()}</div>
      ${j.status === 'running' ? `<div class="bar" style="margin-top:6px"><i style="width:${j.total ? Math.round((100 * j.done) / j.total) : 5}%"></i></div>` : ''}</div>
      <div class="jstatus">${jobPill(j)}</div></div>`).join('')}</div>
    <div class="card" id="jobdetail"></div></div>`;
  on('[data-job]', 'click', (e) => {
    current.logJob = e.currentTarget.dataset.job;
    tabActivity(el, P);
  }, el);
  const j = await api(`/api/jobs/${pick}`);
  current.logJob = j.id;
  qs('#jobdetail').innerHTML = `<div class="row" style="margin-bottom:10px"><h3 class="grow" style="margin:0">${esc(j.title)}</h3>
      ${j.status === 'running' ? '<button class="danger small" id="stop">Stop</button>' : ''}
      ${j.status === 'failed' && j.type === 'generate' ? `<a class="btn small" href="#/p/${P.id}/generate">Retry</a>` : ''}</div>
    ${j.error ? `<div class="errbox" style="margin-bottom:10px">${esc(j.error)}</div>` : ''}
    ${usageBox(j.usage)}
    <div class="log" id="joblog">${j.log.map((l) => `<div class="${/ERROR/.test(l) ? 'err' : ''}">${esc(l)}</div>`).join('')}</div>`;
  const box = qs('#joblog');
  box.scrollTop = box.scrollHeight;
  const stop = qs('#stop');
  if (stop) {
    stop.onclick = (e) =>
      busy(e.currentTarget, async () => {
        if (!confirm('Stop this job? Finished files are kept; work in progress is lost.')) return;
        await api(`/api/jobs/${j.id}/stop`, { method: 'POST' });
      });
  }
}

// ---- options
function tabOptions(el, P) {
  el.innerHTML = `<form id="opts" class="stack">
    <div class="card"><div class="field"><label>Idea</label><textarea name="idea" rows="3">${esc(P.idea)}</textarea></div></div>
    <div class="card"><h2>Format and quality</h2>
      <p class="warnbox small">Changing languages or episode count after episodes are written: Claude only writes new text for new episodes. Ask it to revise old ones, or rewrite them.</p>
      ${optionsForm(P.options, P.budget_usd)}</div>
    <div class="row end"><button>Save options</button></div></form>
    <div class="card" id="export-pack">
      <h2>Export this drama</h2>
      <p class="muted small">One .drama.zip with everything: story, characters, pictures, clips, voices and finished videos. Import it on another computer (Your dramas → Import) to carry on where you left off. Your Google Cloud project id and run logs are never included.</p>
      <div class="stack" style="gap:8px;margin:12px 0">
        <label class="row small"><input type="checkbox" id="px-exports" checked style="width:auto"> Exported videos (labels and joined series) <span class="muted" id="px-exports-mb"></span></label>
        <label class="row small"><input type="checkbox" id="px-work" style="width:auto"> Work files (assembly leftovers; free to rebuild) <span class="muted" id="px-work-mb"></span></label>
        <label class="row small"><input type="checkbox" id="px-clean" style="width:auto"> Clean copy for sharing (leaves out the idea chat and money spent)</label>
      </div>
      <div class="row"><a class="btn" id="px-go" href="#">${ic('folder')} Export .drama.zip</a><span class="small muted" id="px-size"></span></div>
    </div>
    <div class="card danger-zone">
      <h2>Delete this project</h2>
      <p class="muted small">Moves the whole project folder (story, characters, pictures, clips, voices, finished and exported videos) to the Trash. You can restore it from there until you empty the Trash. Money already spent with Google is not refunded.</p>
      <div class="row"><input id="del-name" placeholder="Type the project name: ${esc(P.title)}" autocomplete="off" style="max-width:420px">
        <button type="button" class="danger" id="del-project" disabled>${ic('trash')} Delete project</button></div>
    </div>`;
  api(`/api/projects/${P.id}/package-info`).then((info) => {
    const fmt = (m) => (m >= 1000 ? `${(m / 1000).toFixed(1)} GB` : `${Math.round(m)} MB`);
    qs('#px-exports-mb').textContent = info.exports_mb ? `· ${fmt(info.exports_mb)}` : '· none yet';
    qs('#px-work-mb').textContent = info.work_mb ? `· ${fmt(info.work_mb)}` : '· none';
    const upd = () => {
      const size = info.total_mb - (qs('#px-exports').checked ? 0 : info.exports_mb) - (qs('#px-work').checked ? 0 : info.work_mb);
      qs('#px-size').textContent = `About ${fmt(size)}`;
      const q = new URLSearchParams({ exports: qs('#px-exports').checked ? '1' : '0', work: qs('#px-work').checked ? '1' : '0', clean: qs('#px-clean').checked ? '1' : '0' });
      qs('#px-go').href = `/api/projects/${encodeURIComponent(P.id)}/package?${q}`;
    };
    qsa('#export-pack input').forEach((i) => (i.onchange = upd));
    upd();
  }).catch(() => {});
  qs('#px-go').onclick = (e) => {
    if (qs('#px-go').getAttribute('href') === '#') return e.preventDefault();
    toast('Packing… your browser saves the file when it is ready.');
  };
  const delName = qs('#del-name');
  delName.oninput = () => (qs('#del-project').disabled = delName.value.trim() !== P.title);
  qs('#del-project').onclick = (e) =>
    busy(e.currentTarget, async () => {
      if (!confirm(`Delete "${P.title}"?\n\nThe project folder goes to the Trash.`)) return;
      const r = await api(`/api/projects/${P.id}/delete`, { method: 'POST', body: { confirm: delName.value.trim() } });
      toast(`Deleted "${r.deleted}" (moved to ${r.where}).`, 'good');
      current.dirty = false;
      location.hash = '#/';
    });
  const form = qs('#opts');
  form._modesInit = { ...(P.modes || {}) };
  bindOptions(form);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    busy(qs('button', form), async () => {
      const { options, budget_usd } = readOptions(form);
      await api(`/api/projects/${P.id}/options`, { method: 'PUT', body: { options, budget_usd, idea: new FormData(form).get('idea') } });
      toast('Options saved.', 'good');
      render();
    });
  });
}

// ---------------------------------------------------------------- usage page
async function viewUsage() {
  const u = await api('/api/usage');
  const l = u.claude.limits;
  const b = u.billing;
  $app.innerHTML = `
    <div class="head"><div><h1>Usage</h1><p class="muted">Your Claude plan and Google spend, now and after every run.</p></div></div>
    <div class="grid2">
      <div class="card"><div class="row" style="margin-bottom:10px"><h2 class="grow" style="margin:0">Claude plan</h2><button class="ghost small" id="refresh-claude">Check now</button></div>
        ${limitBar('5-hour window', l?.five_hour)}
        ${limitBar('Weekly', l?.seven_day)}
        <p class="small muted" style="margin-top:10px">Reported by Claude Code on every call; last updated ${esc(agoText(l?.at))}. <b>Check now</b> makes one tiny Haiku call to read it.</p>
        <table style="margin-top:6px"><tbody>
          <tr><td>Calls from this studio</td><td class="num">${u.claude.calls}</td></tr>
          <tr><td>Tokens in / out</td><td class="num">${fmtTokens(u.claude.input_tokens)} / ${fmtTokens(u.claude.output_tokens)}</td></tr>
          <tr><td>Same tokens on the API would cost</td><td class="num">${money(u.claude.api_equivalent_usd)}</td></tr>
        </tbody></table>
        <p class="small muted" style="margin-top:8px">Covered by your Claude subscription: no extra charge.</p>
      </div>
      <div class="card"><h2>Google</h2>
        <table><tbody>
          <tr><td>Project</td><td class="num">${esc(u.google_project || 'not set')}</td></tr>
          <tr><td>Billing</td><td class="num">${b ? (b.enabled ? `<span class="pill good">on</span> ${esc(b.account || '')}` : b.enabled === false ? '<span class="pill bad">off</span>' : `<span class="muted">${esc(b.error || 'unknown')}</span>`) : '–'}</td></tr>
          <tr><td>Spent today (app estimate)</td><td class="num">${money(u.google.today_usd)}</td></tr>
          <tr><td>Spent in total (app estimate)</td><td class="num">${money(u.google.estimated_usd)}</td></tr>
        </tbody></table>
        <p class="small muted" style="margin-top:10px">Google does not let apps read your live balance or free-trial credits. These are the studio's estimates from the prices in each project's config. Exact charges and remaining credits:</p>
        <div class="row">${b?.reportsUrl ? `<a class="btn small" href="${esc(b.reportsUrl)}" target="_blank" rel="noopener">Billing reports ${ic('external')}</a>` : ''}${b?.creditsUrl ? `<a class="btn ghost small" href="${esc(b.creditsUrl)}" target="_blank" rel="noopener">Credits ${ic('external')}</a>` : ''}</div>
      </div>
    </div>
    ${u.projects.length ? `<div class="card"><h2>Budgets</h2><table><thead><tr><th>Drama</th><th class="num">Spent</th><th class="num">Budget</th><th class="num">Left</th><th style="width:30%"></th></tr></thead><tbody>
      ${u.projects.map((p) => `<tr class="click" data-p="${esc(p.id)}"><td>${esc(p.title)}</td><td class="num">${money(p.spent_usd)}</td><td class="num">${money(p.budget_usd)}</td><td class="num">${money(p.budget_usd - p.spent_usd)}</td>
        <td><div class="bar"><i style="width:${p.budget_usd ? Math.min(100, (100 * p.spent_usd) / p.budget_usd) : 0}%"></i></div></td></tr>`).join('')}</tbody></table></div>` : ''}
    <div class="card"><h2>Runs</h2>${u.runs.length ? `<table><thead><tr><th>Run</th><th>When</th><th class="num">Claude 5-hour</th><th class="num">Claude tokens</th><th class="num">Google</th><th class="num">Project spent</th></tr></thead><tbody>
      ${u.runs.map((r) => {
        const c = r.usage?.claude || {};
        const g = r.usage?.google || {};
        return `<tr><td>${esc(r.title)} <span class="pill ${r.status === 'done' ? 'good' : r.status === 'failed' ? 'bad' : 'warn'}">${esc(r.status)}</span></td>
          <td class="small muted">${new Date(r.started).toLocaleString()}</td>
          <td class="num">${c.calls ? arrow(c.before?.five_hour?.utilization, c.after?.five_hour?.utilization, pct) : '–'}</td>
          <td class="num">${c.calls ? `${fmtTokens(c.input_tokens)} / ${fmtTokens(c.output_tokens)}` : '–'}</td>
          <td class="num">${g.usd ? money(g.usd) : '–'}</td>
          <td class="num">${g.spent_before != null && g.spent_after != null && g.spent_after !== g.spent_before ? arrow(g.spent_before, g.spent_after, money) : '–'}</td></tr>`;
      }).join('')}</tbody></table>` : '<p class="muted">No runs yet. Each writing or generation run will show its usage here, before and after.</p>'}</div>`;
  on('[data-p]', 'click', (e) => (location.hash = `#/p/${e.currentTarget.dataset.p}`));
  qs('#refresh-claude').onclick = (e) =>
    busy(e.currentTarget, async () => {
      await api('/api/usage/refresh', { method: 'POST' });
      loadAccounts();
      render();
    });
}

// ---------------------------------------------------------------- settings
function accountsCard(sys) {
  const { claude, google } = sys.accounts;
  const mismatch = google.ok && google.cliEmail && google.email && google.cliEmail !== google.email;
  return `<div class="card" style="margin-bottom:16px"><h2>Signed-in accounts</h2>
    <div class="acct-grid">
      <div class="acct-card"><div class="small muted">Claude (writes the story)</div>
        <div class="email">${esc(claude.ok ? claude.email || 'signed in' : 'Not signed in')}</div>
        <div class="small muted">${claude.ok ? esc([claude.plan && `${claude.plan} plan`, claude.method].filter(Boolean).join(' · ')) : 'Use <b>Sign in</b> next to Claude sign-in below.'}</div>
        <div class="small muted" style="margin-top:6px">To switch: run <code>claude auth logout</code>, then <code>claude auth login</code>.</div></div>
      <div class="acct-card"><div class="small muted">Google (images, video, voice; billing)</div>
        <div class="email">${esc(google.ok ? google.email || 'signed in' : 'Not signed in')}</div>
        <div class="small muted">${google.ok ? 'Google Cloud application default login' : 'Use Sign in with Google below.'}</div>
        <div class="small muted" style="margin-top:6px">To switch: press <b>Sign in with Google</b> and choose the other account.</div></div>
    </div>
    ${mismatch ? `<div class="warnbox small" style="margin-top:12px">The gcloud command line is signed in as <b>${esc(google.cliEmail)}</b>, but the studio generates with <b>${esc(google.email)}</b>. "Load my projects" lists projects of the command-line account. To use one account for both, run <code>gcloud auth login</code> with the same account.</div>` : ''}
  </div>`;
}

// ---- setup: installs run as jobs; this box shows the live log until it ends
async function watchSetupJob(job) {
  return watchJobBox(job, '#setup-log');
}
/** Show a job's live log in a box until it ends, then re-render the page. */
async function watchJobBox(job, sel, doneText = 'Setup step finished.') {
  const box = qs(sel);
  if (!box) return;
  box.hidden = false;
  for (;;) {
    const j = await api(`/api/jobs/${job.id}`).catch(() => null);
    if (!j || !qs(sel)) return;
    box.innerHTML = `<div class="row" style="margin-bottom:8px"><b class="grow">${esc(j.title)}</b>${jobPill(j)}</div><pre class="log">${esc(j.log.slice(-40).join('\n'))}</pre>`;
    const pre = qs('pre', box);
    pre.scrollTop = pre.scrollHeight;
    if (j.status !== 'running') {
      toast(j.status === 'done' ? doneText : `Stopped: ${j.error || j.status}`, j.status === 'done' ? 'good' : 'bad');
      setTimeout(() => qs(sel) && render(), 1500);
      return;
    }
    await new Promise((r) => setTimeout(r, 1200));
  }
}
async function startSetup(btn, path, body) {
  await busy(btn, async () => {
    const r = await api(path, { method: 'POST', body });
    if (r.id) watchSetupJob(r);
    else toast(r.detail, r.started ? 'good' : '');
  });
}

async function viewSettings() {
  const [s, sys] = await Promise.all([api('/api/settings'), api('/api/system')]);
  const running = (await api('/api/jobs').catch(() => [])).find((j) => j.type === 'setup' && j.status === 'running');
  const install = (tool, label = 'Install') => `<button class="small" data-install="${tool}" ${running ? 'disabled' : ''}>${label}</button>`;
  const check = (ok, title, detail, help = '', action = '') => `<div class="check"><span class="dot ${ok ? 'ok' : ''}"></span><div><b>${esc(title)}</b><div class="small muted">${esc(detail)}</div>${!ok && help ? `<div class="small" style="margin-top:6px">${help}</div>` : ''}</div><div class="row">${!ok && action ? action : ''}${pill(ok, 'ready', 'action needed')}</div></div>`;
  const missing = [!sys.claude.ok, !sys.claudeLogin.ok, !sys.python.ok, !sys.gcloud.ok, !sys.googleAuth.ok, !sys.vertexProject.ok].filter(Boolean).length;
  $app.innerHTML = `
    <div class="head"><div><h1>Settings</h1><p class="muted">Everything runs on this computer. No keys are stored in the app: Claude uses your Claude Code login, Google uses your gcloud login.</p></div>
      <button class="ghost" id="recheck">Check again</button></div>
    ${missing ? `<div class="card setup-hero">
      <div class="grow"><h2 style="margin:0 0 4px">Set up everything automatically</h2>
        <p class="muted small" style="margin:0">Installs what is missing (Python, Google Cloud CLI, Claude Code) into your user folder, with no admin password, then opens the Claude and Google sign-ins. About 2 minutes. ffmpeg is built in.</p></div>
      <button id="auto-setup" ${running ? 'disabled' : ''}>${ic('check')} Set up everything</button></div>` : ''}
    <div class="card" id="setup-log" hidden></div>
    ${accountsCard(sys)}
    <div class="grid2">
      <div class="card"><h2>Tools</h2>
        ${check(sys.claude.ok, 'Claude Code', sys.claude.detail, 'Writes the story with your Claude plan. Installs with Anthropic\'s official installer.', install('claude'))}
        ${sys.claude.ok ? check(sys.claudeLogin.ok, 'Claude sign-in', sys.claudeLogin.detail, 'Opens a terminal window: sign in with your Claude account in the browser, then come back.', `<button class="small" id="claude-login">Sign in</button>`) : ''}
        ${check(sys.python.ok, 'Python 3', sys.python.detail, 'Runs the generation engine. Installs a private copy for the studio only (with uv).', install('python'))}
        ${check(sys.ffmpeg.ok, 'ffmpeg', sys.ffmpeg.detail, 'Mac: <code>brew install ffmpeg</code> · Windows: <code>winget install ffmpeg</code>')}
        ${check(sys.gcloud.ok, 'Google Cloud CLI', sys.gcloud.detail, 'Signs in to Google for images, video and voice. Installs Google\'s official copy for the studio only.', install('gcloud'))}
        ${check(sys.googleAuth.ok, 'Google sign-in', sys.googleAuth.detail, '', sys.gcloud.ok ? '<button class="small" id="glogin2">Sign in</button>' : '')}
        ${check(sys.vertexProject.ok, 'Google Cloud project', sys.vertexProject.detail)}
      </div>
      <div class="card"><h2>Connect Google</h2>
        <ol class="guide">
          <li>Install the Google Cloud CLI (see Tools).</li>
          <li>Sign in. This opens Google in your browser:<div class="row" style="margin-top:6px"><button class="small" id="glogin" ${sys.gcloud.ok ? '' : 'disabled'}>Sign in with Google</button><span class="small muted">or run <code>gcloud auth application-default login</code></span></div></li>
          <li>Pick the Google Cloud project to bill (billing must be on):
            <div class="row" style="margin-top:6px"><select id="gproj" class="grow"><option value="${esc(s.vertex_project)}">${esc(s.vertex_project || '— choose —')}</option></select><button class="ghost small" id="gload" ${sys.googleAuth.ok ? '' : 'disabled'}>Load my projects</button></div>
            <input id="gproj-manual" placeholder="or type the project ID" style="margin-top:6px" value="${esc(s.vertex_project)}"></li>
          <li>Turn on Vertex AI for that project once (free; billing must be on):
            <div class="row" style="margin-top:6px"><button class="ghost small" id="vertex" ${sys.googleAuth.ok && s.vertex_project ? '' : 'disabled'}>Turn on Vertex AI</button><span class="small muted">or run <code>gcloud services enable aiplatform.googleapis.com</code></span></div></li>
        </ol>
      </div>
    </div>
    <div class="card"><h2>Studio</h2>
      <div class="grid3">
        <div class="field"><label>Claude model for writing</label><select id="model">${[['sonnet', 'Sonnet: fast, light on your plan'], ['opus', 'Opus: best writing, uses more of your plan'], ['haiku', 'Haiku: quickest']].map(([v, l]) => `<option value="${v}" ${v === s.claude_model ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <div class="field"><label>Google requests at the same time</label><input id="par" type="number" min="1" max="16" value="${s.max_parallel}"></div>
        <div class="field"><label>Default budget per new drama (USD)</label><input id="budget" type="number" min="0" value="${s.default_budget_usd}"></div>
      </div>
      <div class="row end"><button id="save-settings">Save settings</button></div>
    </div>`;
  qs('#recheck').onclick = () => {
    loadAccounts();
    render();
  };
  loadAccounts();
  qs('#gproj').onchange = (e) => (qs('#gproj-manual').value = e.target.value);
  on('[data-install]', 'click', (e) => startSetup(e.currentTarget, '/api/setup/install', { tool: e.currentTarget.dataset.install }));
  const auto = qs('#auto-setup');
  if (auto) auto.onclick = () => startSetup(auto, '/api/setup/auto');
  const cl = qs('#claude-login');
  if (cl) cl.onclick = () => startSetup(cl, '/api/setup/claude-login');
  const gl2 = qs('#glogin2');
  if (gl2) gl2.onclick = () => startSetup(gl2, '/api/google/login');
  qs('#vertex').onclick = (e) => startSetup(e.currentTarget, '/api/setup/vertex');
  if (running) watchSetupJob(running);
  qs('#glogin').onclick = (e) =>
    busy(e.currentTarget, async () => {
      const r = await api('/api/google/login', { method: 'POST' });
      toast(r.detail, r.started ? 'good' : '');
    });
  qs('#gload').onclick = (e) =>
    busy(e.currentTarget, async () => {
      const r = await api('/api/google/projects');
      if (!r.ok) throw new Error(r.detail || 'Could not list projects.');
      qs('#gproj').innerHTML = `<option value="">— choose —</option>${r.projects.map((p) => `<option value="${esc(p.projectId)}" ${p.projectId === s.vertex_project ? 'selected' : ''}>${esc(p.name)} (${esc(p.projectId)})</option>`).join('')}`;
    });
  qs('#save-settings').onclick = (e) =>
    busy(e.currentTarget, async () => {
      await api('/api/settings', { method: 'PUT', body: {
        vertex_project: qs('#gproj-manual').value,
        claude_model: qs('#model').value,
        max_parallel: Number(qs('#par').value),
        default_budget_usd: Number(qs('#budget').value),
      } });
      toast('Settings saved.', 'good');
      render();
    });
}

// ---------------------------------------------------------------- start
window.addEventListener('hashchange', render);
window.addEventListener('beforeunload', (e) => {
  if (current.dirty) e.preventDefault();
});
(async () => {
  const s = await api('/api/session').catch(() => ({}));
  if (s.needsSetup) history.replaceState(null, '', '#/setup');
  else if (!s.user) history.replaceState(null, '', '#/login');
  else startEvents();
  setupNotifyButton();
  render();
})();

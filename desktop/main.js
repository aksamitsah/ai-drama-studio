// AI Drama Studio desktop app: runs the same local server inside the app and shows it in a window.
// Your data lives in your user folder, not inside the app, so updates and reinstalls keep it:
//   settings, accounts, tools:  <user data>/data, <user data>/tools   (e.g. ~/Library/Application Support/AI Drama Studio)
//   dramas and videos:          ~/Movies/AI Drama Studio (Mac) · Documents\AI Drama Studio (Windows)
import { app, BrowserWindow, dialog, shell } from 'electron';
import net from 'node:net';
import path from 'node:path';

if (!app.requestSingleInstanceLock()) app.quit();

let win = null;
let url = null;
let listJobs = () => []; // set once the server is loaded

/** The preferred port if it is free, otherwise any free one (cookies are per host, so the port may change). */
function freePort(preferred) {
  const tryPort = (port) =>
    new Promise((resolve) => {
      const srv = net.createServer();
      srv.once('error', () => resolve(null));
      srv.listen(port, '127.0.0.1', () => {
        const p = srv.address()?.port ?? port;
        srv.close(() => resolve(p));
      });
    });
  return tryPort(preferred).then((p) => p ?? tryPort(0));
}

const isLocal = (u) => {
  try {
    const x = new URL(u);
    return ['127.0.0.1', 'localhost'].includes(x.hostname) && url && x.port === new URL(url).port;
  } catch {
    return false;
  }
};

function createWindow() {
  win = new BrowserWindow({
    width: 1360,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: '#14110e',
    title: 'AI Drama Studio',
    show: false,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  // Links to other sites (Google Cloud console, docs) open in the normal browser.
  win.webContents.setWindowOpenHandler(({ url: u }) => {
    if (isLocal(u)) return { action: 'allow' };
    shell.openExternal(u);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, u) => {
    if (!isLocal(u)) {
      e.preventDefault();
      shell.openExternal(u);
    }
  });
  win.once('ready-to-show', () => win.show());
  win.on('closed', () => (win = null));
  win.loadURL(url);
}

app.on('second-instance', () => {
  if (!win) return createWindow();
  if (win.isMinimized()) win.restore();
  win.focus();
});

app.whenReady().then(async () => {
  const user = app.getPath('userData');
  const home = app.getPath('home');
  process.env.DRAMA_STUDIO_DATA ||= path.join(user, 'data');
  process.env.DRAMA_STUDIO_TOOLS ||= path.join(user, 'tools');
  process.env.DRAMA_STUDIO_PROJECTS ||= process.platform === 'darwin'
    ? path.join(home, 'Movies', 'AI Drama Studio')
    : path.join(app.getPath('documents'), 'AI Drama Studio');
  process.env.HOST = '127.0.0.1';
  process.env.PORT = String(await freePort(4317));
  try {
    await import('../server/index.js'); // starts listening
    ({ listJobs } = await import('../server/jobs.js'));
  } catch (e) {
    dialog.showErrorBox('AI Drama Studio could not start', String(e?.stack || e));
    app.quit();
    return;
  }
  url = `http://127.0.0.1:${process.env.PORT}/`;
  createWindow();
  app.on('activate', () => {
    if (!win) createWindow();
  });
});

// Closing the last window on a Mac keeps the app (and any running generation) alive, like other Mac apps.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// Do not lose a paid generation by accident.
let confirmedQuit = false;
app.on('before-quit', (e) => {
  if (confirmedQuit) return;
  const running = listJobs().filter((j) => j.status === 'running');
  if (!running.length) return;
  e.preventDefault();
  const response = dialog.showMessageBoxSync({
    type: 'warning',
    buttons: ['Keep running', 'Quit anyway'],
    defaultId: 0,
    cancelId: 0,
    message: `${running.length === 1 ? 'A job is' : `${running.length} jobs are`} still running`,
    detail: `${running.map((j) => j.title).join('\n')}\n\nQuitting stops it. Files already made are kept and are never paid for again.`,
  });
  if (response === 1) {
    confirmedQuit = true;
    app.quit();
  }
});

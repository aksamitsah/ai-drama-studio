// Local accounts: passwords hashed with scrypt, sessions in memory, cookie is a random token.
import crypto from 'node:crypto';
import path from 'node:path';
import { DATA_DIR, readJson, writeJson } from './util.js';

const USERS_FILE = path.join(DATA_DIR, 'users.json');
const SESSIONS_FILE = path.join(DATA_DIR, 'sessions.json');
const SESSION_DAYS = 14;
// Saved to disk so a restart keeps you logged in. Only a SHA-256 of each token is stored.
const sessions = new Map(Object.entries(readJson(SESSIONS_FILE, {}))); // sha256(token) -> { username, expires }
const tokenKey = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');
function saveSessions() {
  const now = Date.now();
  for (const [k, s] of sessions) if (s.expires < now) sessions.delete(k);
  writeJson(SESSIONS_FILE, Object.fromEntries(sessions));
}

const users = () => readJson(USERS_FILE, { users: [] }).users;

export const needsSetup = () => users().length === 0;

function hash(password, salt) {
  return crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');
}

export function validCredentials(username, password) {
  if (typeof username !== 'string' || !/^[a-zA-Z0-9_.-]{3,32}$/.test(username)) {
    return 'Username: 3 to 32 letters, numbers, dot, dash or underscore.';
  }
  if (typeof password !== 'string' || password.length < 8) return 'Password: at least 8 characters.';
  return null;
}

export function createUser(username, password) {
  const err = validCredentials(username, password);
  if (err) throw new Error(err);
  const list = users();
  if (list.some((u) => u.username === username)) throw new Error('That username is taken.');
  const salt = crypto.randomBytes(16).toString('hex');
  list.push({ username, salt, hash: hash(password, salt), created: new Date().toISOString() });
  writeJson(USERS_FILE, { users: list });
}

export function checkPassword(username, password) {
  const u = users().find((x) => x.username === username);
  // Hash even when the user is unknown so timing does not reveal which usernames exist.
  const salt = u?.salt || 'no-such-user-salt';
  const h = Buffer.from(hash(String(password || ''), salt), 'hex');
  const ok = u ? crypto.timingSafeEqual(h, Buffer.from(u.hash, 'hex')) : false;
  return ok ? u.username : null;
}

export function startSession(username) {
  const token = crypto.randomBytes(32).toString('base64url');
  sessions.set(tokenKey(token), { username, expires: Date.now() + SESSION_DAYS * 864e5 });
  saveSessions();
  return token;
}

export function sessionUser(token) {
  if (!token) return null;
  const k = tokenKey(token);
  const s = sessions.get(k);
  if (!s) return null;
  if (s.expires < Date.now()) {
    sessions.delete(k);
    saveSessions();
    return null;
  }
  return s.username;
}

export function endSession(token) {
  if (token && sessions.delete(tokenKey(token))) saveSessions();
}
// Cookies are shared by every port on localhost: name the cookie after the port, so two studios don't log each other out.
export const COOKIE = `ds_session_${Number(process.env.PORT || 4317)}`;
export const cookieOptions = {
  path: '/',
  httpOnly: true,
  sameSite: 'strict',
  maxAge: SESSION_DAYS * 86400,
};

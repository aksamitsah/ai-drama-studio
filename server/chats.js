// Idea chats (brainstorms with Claude), saved one file per chat in data/chats/.
// A chat that led to a drama also gets a copy in that project's folder (idea_chat.json).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR, readJson, writeJson } from './util.js';

const DIR = path.join(DATA_DIR, 'chats');
const ID = /^[a-f0-9]{12}$/;
const MAX_MESSAGES = 40;

const file = (id) => (ID.test(String(id)) ? path.join(DIR, `${id}.json`) : null);

export function getChat(id) {
  const f = file(id);
  return f ? readJson(f, null) : null;
}

function save(chat) {
  chat.updated = new Date().toISOString();
  writeJson(file(chat.id), chat);
  return chat;
}

const titleFrom = (text) => {
  const t = String(text).trim().replace(/\s+/g, ' ');
  return t.length > 60 ? `${t.slice(0, 57)}…` : t;
};

/** Keep only well-formed messages (used for imports and stored data). */
export function cleanMessages(list) {
  const out = [];
  for (const m of Array.isArray(list) ? list : []) {
    if (!['user', 'assistant'].includes(m?.role) || typeof m.content !== 'string' || !m.content.trim()) continue;
    const msg = { role: m.role, content: m.content.slice(0, 4000) };
    if (m.role === 'assistant' && Array.isArray(m.ideas)) {
      msg.ideas = m.ideas.slice(0, 5).map((i) => {
        const o = {};
        for (const k of ['title', 'logline', 'hook', 'genre', 'audience', 'twist', 'why']) o[k] = String(i?.[k] ?? '').slice(0, 1000);
        return o;
      });
    }
    out.push(msg);
  }
  return out.slice(-MAX_MESSAGES);
}

export function createChat(messages = []) {
  const clean = cleanMessages(messages);
  const first = clean.find((m) => m.role === 'user');
  return save({
    id: crypto.randomBytes(6).toString('hex'),
    title: first ? titleFrom(first.content) : 'New chat',
    created: new Date().toISOString(),
    messages: clean,
    projects: [],
  });
}

/** Add one exchange (your message + Claude's answer). Saved only when Claude answered. */
export function addExchange(chat, userText, answer) {
  if (!chat.messages.some((m) => m.role === 'user')) chat.title = titleFrom(userText);
  chat.messages.push({ role: 'user', content: userText });
  chat.messages.push(...cleanMessages([{ role: 'assistant', content: answer.reply || '…', ideas: answer.ideas || [] }]));
  chat.messages = chat.messages.slice(-MAX_MESSAGES);
  return save(chat);
}

export function renameChat(chat, title) {
  chat.title = titleFrom(title) || chat.title;
  return save(chat);
}

export function listChats() {
  let names = [];
  try {
    names = fs.readdirSync(DIR).filter((n) => n.endsWith('.json'));
  } catch {
    return [];
  }
  return names
    .map((n) => readJson(path.join(DIR, n), null))
    .filter(Boolean)
    .map((c) => ({
      id: c.id,
      title: c.title,
      created: c.created,
      updated: c.updated,
      messages: c.messages.length,
      ideas: c.messages.reduce((s, m) => s + (m.ideas?.length || 0), 0),
      projects: c.projects || [],
    }))
    .sort((a, b) => String(b.updated).localeCompare(String(a.updated)));
}

export function deleteChat(id) {
  const f = file(id);
  if (!f || !fs.existsSync(f)) return false;
  fs.unlinkSync(f);
  return true;
}

/** Remember that this chat produced a project, and keep a copy inside the project folder. */
export function linkChatToProject(chat, projectId, projectDir) {
  if (!chat.projects.includes(projectId)) chat.projects.push(projectId);
  save(chat);
  writeJson(path.join(projectDir, 'idea_chat.json'), { id: chat.id, title: chat.title, created: chat.created, messages: chat.messages });
}

/** The chat copy saved with a project (stays even if the chat is deleted from history). */
export function projectChat(projectDir) {
  return readJson(path.join(projectDir, 'idea_chat.json'), null);
}

// Shared test setup: every test file gets its own throwaway data and projects folders.
// Import this BEFORE any server module, because they read these folders when they load.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'ads-test-'));
process.env.DRAMA_STUDIO_DATA = path.join(TMP, 'data');
process.env.DRAMA_STUDIO_PROJECTS = path.join(TMP, 'projects');
process.env.DRAMA_STUDIO_TOOLS = path.join(TMP, 'tools');
fs.mkdirSync(process.env.DRAMA_STUDIO_PROJECTS, { recursive: true });

process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));

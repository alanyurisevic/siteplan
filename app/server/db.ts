import { Database } from 'bun:sqlite';
import { join } from 'path';
import { DATA } from './config.ts';

export const db = new Database(join(DATA, 'siteplan.db'), { create: true });
db.exec(`PRAGMA busy_timeout=8000; PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS chats(
  id TEXT PRIMARY KEY, project TEXT NOT NULL, folder TEXT NOT NULL, title TEXT NOT NULL, session TEXT, forkOf TEXT,
  model TEXT NOT NULL, state TEXT NOT NULL, pid INTEGER, pidStarted TEXT, created INTEGER NOT NULL, updated INTEGER NOT NULL, closed INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS entries(
  chat TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE, seq INTEGER NOT NULL, kind TEXT NOT NULL, ref TEXT, body TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(chat, seq));
CREATE INDEX IF NOT EXISTS entry_ref ON entries(chat, ref);
CREATE TABLE IF NOT EXISTS asks(
  id TEXT PRIMARY KEY, chat TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE, tool TEXT NOT NULL, view TEXT NOT NULL, status TEXT NOT NULL, at INTEGER NOT NULL, answered INTEGER);
CREATE TABLE IF NOT EXISTS trust(folder TEXT PRIMARY KEY, print TEXT NOT NULL, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT NOT NULL);`);

export const getMeta = (k: string) => (db.query('SELECT v FROM meta WHERE k=?').get(k) as any)?.v as string | undefined;
export const setMeta = (k: string, v: string) => db.query('INSERT INTO meta VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k, v);
// Added after the first version, so an existing database gains them here.
for (const c of ["effort TEXT NOT NULL DEFAULT ''", 'plan INTEGER NOT NULL DEFAULT 0']) if (!(db.query('PRAGMA table_info(chats)').all() as any[]).some(x => x.name === c.split(' ')[0])) db.exec('ALTER TABLE chats ADD COLUMN ' + c);

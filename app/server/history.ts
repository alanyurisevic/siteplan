/** Past Claude sessions: the app's own copy of what was said, so later clean-ups elsewhere can't lose it. The originals are only read. */
import { createReadStream, existsSync, mkdirSync, readdirSync, statSync, unlinkSync, copyFileSync, renameSync } from 'fs';
import { createInterface } from 'readline';
import { basename, join } from 'path';
import { DATA, EVERYDAY, HOME } from './config.ts';
import { db, getMeta, setMeta } from './db.ts';
import { projects } from './catalog.ts';
import { file, matcher, tally } from './filing.ts';
import { redact } from './redact.ts';

db.exec(`CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY, path TEXT NOT NULL, stamp TEXT NOT NULL, title TEXT NOT NULL, first TEXT NOT NULL, started TEXT NOT NULL, ended TEXT NOT NULL,
  prompts INTEGER NOT NULL, background INTEGER NOT NULL, projects TEXT NOT NULL, why TEXT NOT NULL, byOwner INTEGER NOT NULL DEFAULT 0, gone INTEGER NOT NULL DEFAULT 0);
CREATE VIRTUAL TABLE IF NOT EXISTS said USING fts5(text, session UNINDEXED, seq UNINDEXED, who UNINDEXED, at UNINDEXED, tokenize='porter unicode61');`);

export type Past = { id: string; title: string; first: string; started: string; ended: string; prompts: number; projects: string[]; why: string; byOwner: number };
const COLS = 'id,title,first,started,ended,prompts,projects,why,byOwner';
export const past = (): Past[] => (db.query(`SELECT ${COLS} FROM sessions WHERE background=0 AND gone=0 ORDER BY ended DESC`).all() as any[]).map(s => ({ ...s, projects: JSON.parse(s.projects) }));
export const known = (id: string) => !!db.query('SELECT 1 FROM sessions WHERE id=? AND gone=0').get(id);
export const transcript = (id: string) => (known(id) ? db.query('SELECT who, at, text FROM said WHERE session=? ORDER BY CAST(seq AS INTEGER)').all(id) : []);
export function search(q: string) {
  const words = q.toLowerCase().match(/[\p{L}\p{N}]+/gu)?.slice(0, 8); if (!words) return [];
  const hits = db.query(`SELECT session, snippet(said,0,'','','…',18) bit FROM said WHERE said MATCH ? ORDER BY rank LIMIT 200`).all(words.map(w => `"${w}"*`).join(' ')) as any[], seen = new Set<string>();
  return hits.filter(h => !seen.has(h.session) && seen.add(h.session)).slice(0, 40);
}
export function refile(id: string, to: string[]) {
  const ok = new Set(['everyday', ...projects().map(p => p.id)]); if (!known(id) || !to.length || to.some(x => !ok.has(x))) return false;
  db.query("UPDATE sessions SET projects=?, why='You filed this', byOwner=1 WHERE id=?").run(JSON.stringify(to), id); return true;
}
/** Removes the app's copy for good. The note that it is gone stops it being imported again. */
export function forget(id: string) { db.transaction(() => { db.query('DELETE FROM said WHERE session=?').run(id); db.query("UPDATE sessions SET gone=1, title='', first='', why='' WHERE id=?").run(id); })(); }

const JOB = /^(── CURRENT MEMORY STATE|CONTEXT:\s|SENTIMENT:|Say (ok|yes)\.$)/;
const clean = (s: string) => s.replace(/<(system-reminder|local-command-[a-z]+|command-(?:name|message|args|contents)|task-notification|ide_[a-z_]+)[^>]*>[\s\S]*?<\/\1>/g, '').trim();
const isTemp = (cwd: string) => /[\\/](AppData[\\/]Local[\\/]Temp|scratchpad)[\\/]|^\\\\wsl[^\\]*\\[^\\]+\\(var\\)?tmp\\|^\/tmp\//i.test(cwd + '\\');

/** Part of each stamp, so a change to the projects or these rules reads every session again. */
const RULES = 3;
export async function importOne(path: string, match: ReturnType<typeof matcher>, list = '') {
  const id = basename(path, '.jsonl'), st = statSync(path), stamp = `${st.size}:${Math.round(st.mtimeMs)}:${RULES}:${list}`;
  const old = db.query('SELECT stamp,byOwner,gone FROM sessions WHERE id=?').get(id) as any; if (old?.gone || old?.stamp === stamp) return false;
  let title = '', named = '', cwd = '', entry = '', started = '', ended = '', prompts = 0, first = ''; const t = tally(), rows: [string, string, string][] = [];
  for await (const line of createInterface({ input: createReadStream(path, 'utf8'), crlfDelay: Infinity })) {
    if (!/"type":"(user|assistant|ai-title|custom-title)"/.test(line)) continue;
    let o: any; try { o = JSON.parse(line); } catch { continue; }
    if (o.type === 'ai-title') { title = o.aiTitle || o.title || title; continue; }
    if (o.type === 'custom-title') { named = o.customTitle || o.title || named; continue; }
    if (o.type !== 'user' && o.type !== 'assistant') continue;
    cwd ||= o.cwd || ''; entry ||= o.entrypoint || ''; if (o.timestamp) { started ||= o.timestamp; ended = o.timestamp; }
    const c = o.message?.content, blocks = typeof c === 'string' ? [{ type: 'text', text: c }] : Array.isArray(c) ? c : [];
    if (o.type === 'assistant') {
      for (const b of blocks) if (b.type === 'tool_use') match.used(t, JSON.stringify(b.input ?? {}).slice(0, 20_000));
      const text = blocks.filter((b: any) => b.type === 'text').map((b: any) => b.text).join('\n').trim(); if (text && !o.isSidechain) rows.push(['ai', o.timestamp || '', text]);
    } else if (!o.isMeta && !o.isSidechain && !o.isCompactSummary && o.toolUseResult === undefined) {
      const text = clean(blocks.filter((b: any) => b.type === 'text').map((b: any) => b.text).join('\n')); if (!text || /^\[Request interrupted/.test(text)) continue;
      prompts++; first ||= text; match.said(t, text, prompts === 1 ? 5 : 2); rows.push(['me', o.timestamp || '', text]);
    }
  }
  title = named || title;
  const own = db.query('SELECT title,project FROM chats WHERE session=?').get(id) as any;
  const background = !own && (cwd.toLowerCase() === EVERYDAY.toLowerCase() || isTemp(cwd) || JOB.test(first) || (!title && prompts <= 1 && entry !== 'cli') || !prompts);
  if (title) match.said(t, title, 6);
  const f = own ? { projects: [own.project], why: 'Started in Siteplan' } : background ? { projects: [], why: '' } : file(t);
  title = redact(own?.title || title || first.split('\n')[0]).slice(0, 120);
  db.transaction(() => {
    db.query('DELETE FROM said WHERE session=?').run(id);
    if (!background) { const q = db.query('INSERT INTO said(text,session,seq,who,at) VALUES(?,?,?,?,?)'); rows.forEach(([who, at, text], i) => q.run(redact(text), id, i, who, at)); }
    db.query(`INSERT INTO sessions(id,path,stamp,title,first,started,ended,prompts,background,projects,why) VALUES(?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET path=excluded.path, stamp=excluded.stamp, title=excluded.title, first=excluded.first, started=excluded.started, ended=excluded.ended, prompts=excluded.prompts, background=excluded.background,
      projects=CASE WHEN byOwner THEN projects ELSE excluded.projects END, why=CASE WHEN byOwner THEN why ELSE excluded.why END`)
      .run(id, path, stamp, title, redact(first).slice(0, 300), started, ended, prompts, background ? 1 : 0, JSON.stringify(f.projects), f.why);
  })();
  return true;
}
export async function importAll(root = process.env.SITEPLAN_SESSIONS || join(HOME, '.claude', 'projects')) {
  const all = projects(), match = matcher(all), list = Bun.hash(JSON.stringify(all.map(p => [p.id, p.name, p.folders]))).toString(36), found = readdirSync(root, { withFileTypes: true }).filter(d => d.isDirectory()).flatMap(d => readdirSync(join(root, d.name)).filter(f => /^[0-9a-f-]{36}\.jsonl$/.test(f)).map(f => join(root, d.name, f)));
  // Claude can leave a shorter, earlier copy of a session under another folder. The fullest one counts.
  const best = new Map<string, { f: string; size: number }>(); for (const f of found) { const size = statSync(f).size, b = best.get(basename(f)); if (!b || size > b.size) best.set(basename(f), { f, size }); }
  const files = [...best.values()].map(b => b.f);
  let n = 0; const next = files[Symbol.iterator]();
  await Promise.all([1, 2, 3, 4].map(async () => { for (const f of next) try { if (await importOne(f, match, list)) n++; } catch (e) { console.error('session skipped', basename(f), String(e)); } }));
  return { files: files.length, changed: n };
}

/* ---- backups ---- */
const BACK = join(DATA, 'backups');
export function backup(day = new Date().toISOString().slice(0, 10)) {
  mkdirSync(BACK, { recursive: true }); const f = join(BACK, `siteplan-${day}.db`); if (existsSync(f)) return f;
  db.query('VACUUM INTO ?').run(f); setMeta('backup', day);
  for (const x of readdirSync(BACK).filter(x => /^siteplan-\d{4}-\d\d-\d\d\.db$/.test(x)).sort().slice(0, -14)) unlinkSync(join(BACK, x));
  return f;
}
export const lastBackup = () => getMeta('backup') || '';
/** Used while the app is closed. The database being replaced is kept beside it. */
export function restore(from: string, data = DATA) {
  const f = join(data, 'siteplan.db'); if (existsSync(f)) renameSync(f, `${f}.before-restore-${Date.now()}`);
  for (const s of ['-wal', '-shm']) if (existsSync(f + s)) unlinkSync(f + s);
  copyFileSync(from, f);
}

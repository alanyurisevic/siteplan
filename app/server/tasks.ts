/** The owner's own to-do list, kept only in Siteplan. */
import { randomUUID } from 'crypto';
import { db } from './db.ts';
import { projects } from './catalog.ts';

db.exec(`CREATE TABLE IF NOT EXISTS tasks(id TEXT PRIMARY KEY, title TEXT NOT NULL, area TEXT NOT NULL, who TEXT NOT NULL, project TEXT NOT NULL, due TEXT NOT NULL, min INTEGER NOT NULL, done TEXT, at INTEGER NOT NULL);`);
export type Task = { id: string; title: string; area: string; who: string; project: string; due: string; min: number; done: string | null; at: number };
export const tasks = () => db.query('SELECT * FROM tasks ORDER BY due, at').all() as Task[];

const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
/** Returns the fields that make sense, or a sentence saying what doesn't. */
function check(b: any): Partial<Task> | string {
  const o: any = {};
  if (b.title !== undefined) { o.title = String(b.title).trim().slice(0, 300); if (!o.title) return 'Give the task a name.'; }
  if (b.area !== undefined) { if (!['Work', 'Home', 'Personal'].includes(b.area)) return 'Choose an area.'; o.area = b.area; }
  if (b.who !== undefined) { if (!['You', 'Claude', 'Duet'].includes(b.who)) return 'Choose who does it.'; o.who = b.who; }
  if (b.project !== undefined) { if (b.project !== 'everyday' && !projects().some(p => p.id === b.project)) return 'That project isn’t in the list.'; o.project = b.project; }
  if (b.due !== undefined) { if (!DAY.test(b.due)) return 'Choose a day.'; o.due = b.due; }
  if (b.min !== undefined) o.min = Math.min(1440, Math.max(0, Math.round(Number(b.min) || 0)));
  if (b.done !== undefined) { if (b.done !== null && !DAY.test(b.done)) return 'Choose a day.'; o.done = b.done; }
  return o;
}
export function addTask(b: any) {
  const o = check({ area: 'Work', who: 'You', project: 'everyday', min: 0, ...b, title: b.title ?? '', due: b.due ?? '', done: null }); if (typeof o === 'string') return o;
  db.query('INSERT INTO tasks VALUES(?,?,?,?,?,?,?,?,?)').run(randomUUID(), o.title!, o.area!, o.who!, o.project!, o.due!, o.min!, null, Date.now()); return '';
}
export function editTask(id: string, b: any) {
  const o = check(b); if (typeof o === 'string') return o; const k = Object.keys(o); if (!k.length) return '';
  return db.query(`UPDATE tasks SET ${k.map(x => x + '=?').join(',')} WHERE id=?`).run(...(Object.values(o) as any[]), id).changes ? '' : 'That task is no longer there.';
}
export const dropTask = (id: string) => { db.query('DELETE FROM tasks WHERE id=?').run(id); };

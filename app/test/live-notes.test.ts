import { afterAll, beforeAll, expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { writeFileSync } from 'fs';
import { join } from 'path';
import { killTree } from '../server/engine.ts';
import { Rig } from './rig.ts';

const rig = new Rig(4866), dir = rig.folder('barn'); writeFileSync(join(rig.data, 'projects.json'), JSON.stringify([{ id: 'barn', name: 'Barn', group: '', host: '', last: '', change: '', folders: ['barn'], paths: [dir] }]));
beforeAll(async () => { await rig.start(); await rig.trust('barn'); }); afterAll(() => killTree(rig.proc.pid!));
test.concurrent('a new chat knows the project’s notes', async () => {
  const db = new Database(join(rig.data, 'siteplan.db')); db.exec('PRAGMA busy_timeout=5000'); db.query("INSERT INTO records VALUES('barn-door','[\"barn\"]','Barn door','Paint the door the colour called Quillfeather.',0,'2026-12-20T00:00:00Z','[]','[]','')").run(); db.close();
  const id = await rig.chat('barn', 'Without using tools: which paint colour do your notes on this project name? Reply with only its name.'); await rig.until(id, ['idle']); expect(await rig.said(id)).toContain('Quillfeather');
});
test.concurrent('three chats can wait at once, and each answer reaches the right one', async () => {
  const ids = await Promise.all(['ash', 'birch', 'cedar'].map(n => rig.chat('barn', `Run this exact command with the Bash tool, once: echo ${n} > ${n}.txt   Then reply done. If it is not allowed, reply no.`)));
  for (const i of ids) await rig.until(i, ['wait']); const all = (await rig.api('state')).asks.filter((a: any) => ids.includes(a.chat)); expect(all).toHaveLength(3);
  const by = (i: number) => all.find((a: any) => a.chat === ids[i]); for (const [i, n] of ['ash', 'birch', 'cedar'].entries()) expect(by(i).view.code).toContain(n);
  await rig.api('ask/' + by(1).id, { decision: 'yes' }); for (const i of [0, 2]) await rig.api('ask/' + by(i).id, { decision: 'no' }); for (const i of ids) await rig.until(i, ['idle']);
  const { existsSync } = await import('fs'); expect(['ash', 'birch', 'cedar'].map(n => existsSync(join(dir, n + '.txt')))).toEqual([false, true, false]);
});
test('tasks are still there after a restart', async () => {
  await rig.api('task', { title: 'Water the plants', due: '2026-12-25' }); killTree(rig.proc.pid!); await Bun.sleep(400); await rig.start(); expect((await rig.api('state')).tasks.map((t: any) => t.title)).toEqual(['Water the plants']);
});

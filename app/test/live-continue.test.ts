import { afterAll, beforeAll, expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { readdirSync, readFileSync, statSync } from 'fs';
import { homedir } from 'os';
import { join } from 'path';
import { killTree } from '../server/engine.ts';
import { Rig } from './rig.ts';

const rig = new Rig(4865); beforeAll(() => rig.start()); afterAll(() => killTree(rig.proc.pid!));
test('an old session carries on in a new chat, and the original file is unchanged', async () => {
  const a = await rig.chat('everyday', 'The code word is tangerine. Reply with only: ok'); const { session } = await rig.until(a, ['idle']); await rig.api(`chat/${a}/close`, {}); await Bun.sleep(1500);
  const root = join(homedir(), '.claude', 'projects'), file = readdirSync(root).map(d => join(root, d, session + '.jsonl')).find(f => { try { return statSync(f).isFile(); } catch { return false; } })!;
  const hash = () => Bun.hash(readFileSync(file)).toString(), was = hash();
  expect((await rig.api('chat', { project: 'everyday', text: 'x', forkOf: session })).code).toBe('bad'); // only sessions the app knows
  const db = new Database(join(rig.data, 'siteplan.db')); db.exec('PRAGMA busy_timeout=5000'); db.query("INSERT INTO sessions(id,path,stamp,title,first,started,ended,prompts,background,projects,why) VALUES(?,?,'','t','','','',1,0,'[]','')").run(session, file); db.close();
  const b = await rig.chat('everyday', 'What is the code word? Reply with only the word.', { forkOf: session }); const c = await rig.until(b, ['idle', 'error']);
  expect((await rig.said(b)).toLowerCase()).toContain('tangerine'); expect(c.session).not.toBe(session); expect(hash()).toBe(was);
  await rig.api(`chat/${b}/say`, { text: 'Say the code word once more.' }); await rig.until(b, ['idle']); expect((await rig.said(b)).toLowerCase().split('tangerine').length).toBeGreaterThan(2); expect(hash()).toBe(was);
});

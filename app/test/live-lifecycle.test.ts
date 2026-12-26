import { afterAll, beforeAll, expect, test } from 'bun:test';
import { killTree } from '../server/engine.ts';
import { Rig } from './rig.ts';

const rig = new Rig(4864);
beforeAll(() => rig.start()); afterAll(() => killTree(rig.proc.pid!));

test('four chats: three work, the fourth waits, stop works, and a crash loses nothing', async () => {
  const long = 'Without using any tools, write a 1500 word story about a lighthouse.';
  const first = await rig.chat('everyday', 'Remember the word marmalade. Reply with only: ok'); await rig.until(first, ['idle']);
  const ids = []; for (let i = 0; i < 4; i++) ids.push(await rig.chat('everyday', long));
  const st = await Promise.all(ids.map(i => rig.state(i))); expect(st.map(c => c.state).sort()).toEqual(['queued', 'work', 'work', 'work']);
  const waiting = ids[st.findIndex(c => c.state === 'queued')], busy = ids.filter(i => i !== waiting);
  await Bun.sleep(3000); const t = Date.now(); await rig.api(`chat/${busy[0]}/stop`, {}); await rig.until(busy[0], ['stopped'], 9000); expect(Date.now() - t).toBeLessThan(9000);
  await rig.until(waiting, ['work'], 5000); // the freed place is used
  const pids = (await rig.api('state')).chats.map((c: any) => c.pid).filter(Boolean); expect(pids.length).toBeGreaterThan(2);
  rig.proc.kill('SIGKILL'); await Bun.sleep(800); await rig.start(); // the server dies without warning
  expect((await rig.state(busy[1])).state).toBe('cut'); expect((await rig.log(busy[1])).at(-1).body.text).toContain('restarted');
  const alive = Bun.spawnSync(['powershell', '-NoProfile', '-Command', `(Get-Process -Id ${pids.join(',')} -ErrorAction SilentlyContinue | Where-Object ProcessName -eq 'claude').Count`]).stdout.toString().trim(); expect(alive || '0').toBe('0');
  await rig.api(`chat/${first}/say`, { text: 'Which word did I ask you to remember? Reply with only the word.' }); await rig.until(first, ['idle']);
  expect((await rig.said(first)).toLowerCase()).toContain('marmalade'); // the conversation carried on
});

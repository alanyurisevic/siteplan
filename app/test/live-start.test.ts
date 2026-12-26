import { afterAll, beforeAll, expect, test } from 'bun:test';
import { existsSync, mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import { killTree } from '../server/engine.ts';
import { Rig } from './rig.ts';

const rig = new Rig(4872), ids = ['site', 'one', 'two', 'three'], dir = Object.fromEntries(ids.map(i => [i, rig.folder(i)]));
writeFileSync(join(rig.data, 'projects.json'), JSON.stringify(ids.map(id => ({ id, name: id, group: '', host: '', last: '', change: '', folders: [id], paths: [dir[id]] }))));
mkdirSync(join(dir.site, '.claude/skills/fruit'), { recursive: true }); writeFileSync(join(dir.site, '.claude/skills/fruit/SKILL.md'), '---\nname: fruit\ndescription: Says the fruit word. USE WHEN fruit\n---\nReply with only the word: tangerine\n');
beforeAll(async () => { await rig.start(); for (const i of ids.slice(1)) await rig.trust(i); }); afterAll(() => killTree(rig.proc.pid!));
const names = async (p: string) => (await rig.api(`commands?project=${p}`)).commands.map((c: any) => c.name);
const args = async (id: string) => { const pid = (await rig.state(id)).pid; return Bun.spawnSync(['powershell', '-NoProfile', '-Command', `(Get-CimInstance Win32_Process -Filter "ProcessId=${Number(pid)}").CommandLine`]).stdout.toString(); };
const write = 'Create a file called a.txt containing the word hi, using the Write tool. Keep the plan to one line and ask me nothing.';

test('/ lists commands, a project’s own only once it is trusted, and one runs', async () => {
  const before = await names('site'); expect(before).toContain('init'); expect(before).not.toContain('fruit'); expect(before).not.toContain('clear');
  await rig.trust('site'); expect(await names('site')).toContain('fruit'); expect((await rig.api('commands?project=site')).commands.find((c: any) => c.name === 'fruit').about).toBe('Says the fruit word.');
  const id = await rig.chat('site', '/fruit'); await rig.finish(id); expect((await rig.said(id)).toLowerCase()).toContain('tangerine');
});
test('a command that answers by itself still shows its answer', async () => { const id = await rig.chat('everyday', '/context'); await rig.until(id, ['idle']); expect((await rig.said(id)).length).toBeGreaterThan(40); });
test('plan first: nothing changes before approval, then strict asking is back', async () => {
  const id = await rig.chat('one', write, { plan: true, model: 'sonnet' }); await rig.until(id, ['wait']); const [a] = await rig.asks(id);
  expect((await rig.log(id)).filter(e => e.kind === 'do' && e.body.add !== undefined && !e.body.plan)).toEqual([]); expect(a.view.kind).toBe('plan'); expect(a.view.code.length).toBeGreaterThan(5); expect(existsSync(join(dir.one, 'a.txt'))).toBe(false);
  await rig.api('ask/' + a.id, { decision: 'yes' }); await rig.until(id, ['wait']); const [b] = await rig.asks(id);
  expect(b.view.kind).toBe('edit'); expect(existsSync(join(dir.one, 'a.txt'))).toBe(false); expect((await rig.state(id)).plan).toBe(0);
  await rig.api('ask/' + b.id, { decision: 'yes' }); await rig.finish(id); expect(existsSync(join(dir.one, 'a.txt'))).toBe(true);
});
test('keep planning changes nothing, and plan mode can be turned off by hand', async () => {
  const id = await rig.chat('two', write, { plan: true, model: 'sonnet' }); await rig.until(id, ['wait']); const [a] = await rig.asks(id); expect(a.view.kind).toBe('plan');
  await rig.api('ask/' + a.id, { decision: 'no' }); await rig.until(id, ['idle', 'wait']); expect((await rig.state(id)).plan).toBe(1); expect(existsSync(join(dir.two, 'a.txt'))).toBe(false);
  await rig.api(`chat/${id}/stop`, {}); await rig.until(id, ['idle', 'stopped']); await rig.api(`chat/${id}/plan`, { plan: false }); expect((await rig.state(id)).plan).toBe(0);
  await rig.api(`chat/${id}/say`, { text: 'Go ahead and write the file now.' }); await rig.until(id, ['wait']); expect((await rig.asks(id))[0].view.kind).toBe('edit');
});
test('effort and Fable reach Claude, and a change mid-chat keeps the conversation', async () => {
  const id = await rig.chat('three', 'Remember the word marmalade. Reply with only: ok', { effort: 'low', model: 'fable' }); await rig.until(id, ['idle']);
  expect(await args(id)).toMatch(/--model fable.*--effort low/); expect((await rig.api(`chat/${id}/effort`, { effort: 'huge' })).status).toBe(409);
  expect((await rig.api(`chat/${id}/effort`, { effort: 'medium' })).ok).toBe(true);
  await rig.api(`chat/${id}/say`, { text: 'Which word? Reply with only the word.' }); await rig.until(id, ['idle']); expect(await args(id)).toContain('--effort medium'); expect((await rig.said(id)).toLowerCase()).toContain('marmalade');
});

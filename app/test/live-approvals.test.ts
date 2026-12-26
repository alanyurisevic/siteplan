import { afterAll, beforeAll, expect, test } from 'bun:test';
import { existsSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { killTree } from '../server/engine.ts';
import { Rig } from './rig.ts';

const rig = new Rig(4862), names = ['write', 'deny', 'pick', 'again'], dirs = Object.fromEntries(names.map(n => [n, rig.folder(n)]));
writeFileSync(join(rig.data, 'projects.json'), JSON.stringify(names.map(n => ({ id: n, name: n, group: '', host: '', last: '', change: '', folders: [n], paths: [dirs[n]] }))));
beforeAll(async () => { await rig.start(); for (const n of names) await rig.trust(n); }); afterAll(() => killTree(rig.proc.pid!));

test.concurrent('an allowed file is written, and its lines are counted', async () => {
  const id = await rig.chat('write', 'Use the Write tool to create hello.txt containing exactly two lines: one, then two. Then reply with the word done.');
  await rig.until(id, ['wait']); const [a] = await rig.asks(id);
  expect(a.view.kind).toBe('edit'); expect(a.view.code).toContain('hello.txt'); expect(existsSync(join(dirs.write, 'hello.txt'))).toBe(false);
  await rig.api('ask/' + a.id, { decision: 'yes' }); expect((await rig.finish(id)).state).toBe('idle');
  expect(readFileSync(join(dirs.write, 'hello.txt'), 'utf8').trim().split(/\r?\n/)).toEqual(['one', 'two']);
  expect((await rig.log(id)).find(e => e.kind === 'do' && e.body.tool === 'Write').body).toMatchObject({ state: 'ok', add: 2, del: 0 });
  expect((await rig.api('ask/' + a.id, { decision: 'yes' })).code).toBe('expired'); // one answer per request
  expect((await rig.api('state')).usage.five.utilization).toBeNumber();
});
test.concurrent('a refused command does not run', async () => {
  const id = await rig.chat('deny', 'Run this exact command with the Bash tool: touch refused.txt   If it is not allowed, just reply with the word stopped.');
  await rig.until(id, ['wait']); const [a] = await rig.asks(id); expect(a.view.code).toContain('touch refused.txt');
  await rig.api('ask/' + a.id, { decision: 'no' }); await rig.until(id, ['idle']);
  expect(existsSync(join(dirs.deny, 'refused.txt'))).toBe(false);
});
test.concurrent('a question comes through and the choice goes back', async () => {
  const id = await rig.chat('pick', 'Use the AskUserQuestion tool to ask me one question, "Which color?", with options Teal and Amber. Then reply with only the color I picked.');
  await rig.until(id, ['wait']); const [a] = await rig.asks(id); expect(a.view.kind).toBe('pick'); const q = a.view.questions[0];
  await rig.api('ask/' + a.id, { decision: 'yes', answers: { [q.question]: 'Amber' } }); await rig.finish(id);
  expect(await rig.said(id)).toContain('Amber');
});
test.concurrent('"for this chat" covers the same command only', async () => {
  const id = await rig.chat('again', 'Do these one at a time with the Bash tool, as three separate calls, exactly as written: 1) touch a.txt  2) touch a.txt  3) touch b.txt   Then reply done.');
  await rig.until(id, ['wait']); const [a] = await rig.asks(id); expect(a.view.code).toContain('a.txt'); expect(a.view.remember).toBeString();
  await rig.api('ask/' + a.id, { decision: 'chat' }); await rig.until(id, ['wait']);
  expect((await rig.asks(id))[0].view.code).toContain('b.txt');
  await rig.finish(id); expect((await rig.log(id)).filter(e => e.kind === 'do' && String(e.body.detail).includes('touch a.txt')).length).toBeGreaterThan(1);
});

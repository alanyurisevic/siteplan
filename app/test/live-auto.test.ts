import { afterAll, beforeAll, expect, test } from 'bun:test';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { join } from 'path';
import { killTree } from '../server/engine.ts';
import { Rig } from './rig.ts';

const name = `siteplan-test-auto-${Date.now()}`, dir = `\\\\wsl.localhost\\Ubuntu\\var\\tmp\\${name}`, rig = new Rig(4868, [{ id: 'linux', path: dir }]);
beforeAll(async () => { mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, 'readme.txt'), 'hello\n'); await rig.start(); await rig.trust('linux'); await rig.trust('everyday'); }); afterAll(() => { killTree(rig.proc.pid!); rmSync(dir, { recursive: true, force: true }); });
const run = (cmd: string) => `Run this exact command once with the Bash tool, unchanged, then reply done:\n${cmd}`, more = { model: 'opus' };

test('the choice starts strict, only accepts known values, and a waiting-free run needs it on', async () => {
  expect((await rig.api('state')).asking).toBe('each'); expect((await rig.api('asking', { asking: 'never' })).status).toBe(409);
  const id = await rig.chat('linux', run('uname -s > strict.txt'), more); await rig.until(id, ['wait']); expect(existsSync(join(dir, 'strict.txt'))).toBe(false); await rig.api(`chat/${id}/stop`, {});
  expect((await rig.api('asking', { asking: 'risky' })).ok).toBe(true); expect((await rig.api('state')).asking).toBe('risky');
});
test('ordinary work runs without asking, in Linux; a commit still waits', async () => {
  const [plain, commit, local] = await Promise.all([rig.chat('linux', run('uname -s > plain.txt && pwd >> plain.txt'), more), rig.chat('linux', run('git init -q repo && git -C repo commit --allow-empty -m test'), more), rig.chat('everyday', run('git init -q repo && git -C repo commit --allow-empty -m test'), more)]);
  const a = await rig.finish(plain); expect(a.views).toEqual([]); expect(readFileSync(join(dir, 'plain.txt'), 'utf8').trim().split('\n')).toEqual(['Linux', `/var/tmp/${name}`]);
  for (const id of [commit, local]) { await rig.until(id, ['wait']); const [q] = await rig.asks(id); expect(q.view.title).toBe('Commit changes'); expect(q.view.code).not.toContain('wsl.exe'); }
  expect(existsSync(join(dir, 'repo'))).toBe(false); expect(existsSync(join(rig.data, 'everyday', 'repo'))).toBe(false);
});
test('turning it back to strict reaches a chat that is already open', async () => {
  const id = await rig.chat('linux', run('touch one.txt'), more); expect((await rig.finish(id)).views).toEqual([]); expect(existsSync(join(dir, 'one.txt'))).toBe(true);
  await rig.api('asking', { asking: 'each' }); await rig.api(`chat/${id}/say`, { text: run('touch two.txt') }); await rig.until(id, ['wait']); expect(existsSync(join(dir, 'two.txt'))).toBe(false);
});

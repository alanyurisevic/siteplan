import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdirSync, writeFileSync, existsSync, readFileSync, rmSync } from 'fs';
import { join } from 'path';
import { killTree } from '../server/engine.ts';
import { Rig } from './rig.ts';
import { wrap } from '../server/wsl.ts';

const name = `siteplan-test-${Date.now()}`, dir = `\\\\wsl.localhost\\Ubuntu\\var\\tmp\\${name}`, rig = new Rig(4863, [{ id: 'linux', path: dir }]);
beforeAll(async () => { mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, 'readme.txt'), 'hello from linux\n'); await rig.start(); await rig.trust('linux'); }); afterAll(() => { killTree(rig.proc.pid!); rmSync(dir, { recursive: true, force: true }); });

test.concurrent('commands run in Linux, quoting intact, after asking', async () => {
  const cmd = `uname -s > "out 1.txt" && pwd >> "out 1.txt" && echo "it's \\$5 & 'ok'" >> "out 1.txt" && command -v git >> "out 1.txt"`;
  const id = await rig.chat('linux', `Run this exact command once with the Bash tool, unchanged, then reply done:\n${cmd}`);
  await rig.until(id, ['wait']); const [a] = await rig.asks(id);
  expect(a.view.wsl).toBe(true); expect(a.view.code).not.toContain('wsl.exe'); expect(existsSync(join(dir, 'out 1.txt'))).toBe(false);
  await rig.finish(id);
  expect(readFileSync(join(dir, 'out 1.txt'), 'utf8').trim().split('\n')).toEqual(['Linux', `/var/tmp/${name}`, `it's $5 & 'ok'`, '/usr/bin/git']);
});
test.concurrent('plain reads need no approval, and the shown command is the real one', async () => {
  const id = await rig.chat('linux', 'Run exactly this with the Bash tool: cat readme.txt   Then repeat the output.');
  const c = await rig.finish(id); expect(c.views).toEqual([]); expect(await rig.said(id)).toContain('hello from linux');
  expect((await rig.log(id)).find(e => e.kind === 'do').body).toMatchObject({ state: 'ok', detail: 'cat readme.txt' });
});
test('nothing runs when the folder is missing', () => {
  const mark = `/var/tmp/${name}/ran`, bash = 'C:/Program Files/Git/bin/bash.exe';
  const r = Bun.spawnSync([bash, '-c', wrap(`touch ${mark}`, { distro: 'Ubuntu', path: '/var/tmp/not-here' })]); expect(r.exitCode).toBe(97); expect(existsSync(join(dir, 'ran'))).toBe(false);
  expect(Bun.spawnSync([bash, '-c', wrap(`touch ${mark}`, { distro: 'Ubuntu', path: `/var/tmp/${name}` })]).exitCode).toBe(0); expect(existsSync(join(dir, 'ran'))).toBe(true);
});

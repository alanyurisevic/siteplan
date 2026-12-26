import { afterAll, beforeAll, expect, test } from 'bun:test';
import { existsSync, mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import { networkInterfaces } from 'os';
import { readsOnly, wrap, wslOf } from '../server/wsl.ts';
import { killTree } from '../server/engine.ts';
import { Rig } from './rig.ts';

const rig = new Rig(4861), dir = rig.folder('site');
writeFileSync(join(rig.data, 'projects.json'), JSON.stringify([{ id: 'site', name: 'site', group: '', host: '', last: '', change: '', folders: ['site'], paths: [dir] }]));
beforeAll(() => rig.start()); afterAll(() => killTree(rig.proc.pid!));

test('reads inside the project are allowed, everything else asks', () => {
  for (const c of ['ls -la web/themes', 'git status', 'git log --oneline -20', 'git diff HEAD', 'cat composer.json', 'pwd', 'grep -rn foo web/themes']) expect([c, readsOnly(c)]).toEqual([c, true]);
  for (const c of ['rm -rf x', 'ls; rm x', 'ls && rm x', 'ls | sh', 'cat a > b', 'cat $HOME/x', 'cat /etc/passwd', 'cat ../other', 'cat ~/x', 'cat .env', 'cat web/sites/default/settings.local.php', 'ls `id`', 'ls $(id)', 'git commit -m x', 'git push', 'git diff --output=x', 'git -c core.pager=x log', 'git log --ext-diff', 'git show --textconv', 'git branch new', 'ls\nrm x', 'wsl.exe ls', 'drush cr', 'find . -delete', 'grep --file=/etc/x y', 'grep -f/etc/passwd x', 'tail -f x', 'git diff --no-index a b', 'git diff -Ox', '', 'cat wp-config.php']) expect([c, readsOnly(c)]).toEqual([c, false]);
});
test('WSL folders are recognised and commands wrapped', () => {
  expect(wslOf('\\\\wsl.localhost\\Ubuntu\\home\\a\\s')).toEqual({ distro: 'Ubuntu', path: '/home/a/s' });
  expect(wslOf('\\\\wsl$\\Ubuntu\\home\\a')).toEqual({ distro: 'Ubuntu', path: '/home/a' });
  expect(wslOf('C:\\Users\\a')).toBeNull();
  expect(wrap('echo 1\nSITEPLAN_END\nrm x', { distro: 'Ubuntu', path: '/a' })).toEndWith("SITEPLAN_END\nrm x\nSITEPLAN_END_");
});
test('only this app, with its own cookie, gets in', async () => {
  const c = { cookie: rig.cookie }, post = { method: 'POST', body: '{}' };
  expect((await rig.raw('/', { headers: c })).status).toBe(200);
  expect((await rig.raw('/')).status).toBe(403);
  expect((await rig.raw('/api/state')).status).toBe(403);
  expect((await rig.raw('/api/state', { headers: { ...c, host: 'evil.example' } })).status).toBe(421);
  expect((await rig.raw('/api/state', { headers: { ...c, host: `localhost:${rig.port}` } })).status).toBe(421);
  expect((await rig.raw('/api/state', { headers: { ...c, 'sec-fetch-site': 'cross-site' } })).status).toBe(403);
  expect((await rig.raw('/api/chat', { ...post, headers: { ...c, 'content-type': 'application/json' } })).status).toBe(403);
  expect((await rig.raw('/api/chat', { ...post, headers: { ...c, origin: 'http://localhost:3000', 'content-type': 'application/json' } })).status).toBe(403);
  expect((await rig.raw('/api/chat', { ...post, headers: { ...c, origin: rig.origin, 'content-type': 'text/plain' } })).status).toBe(403);
  expect((await rig.raw('/ws', { headers: { ...c, origin: 'http://evil.example', upgrade: 'websocket' } })).status).toBe(403);
  expect((await rig.raw('/launch', { method: 'POST', headers: { 'x-siteplan-key': 'x' } })).status).toBe(403);
  expect((await rig.raw('/open?code=nope')).status).toBe(403);
  for (const p of ['/..%2f..%2fserver%2fconfig.ts', '/%2e%2e/package.json']) expect((await rig.raw(p, { headers: c })).status).toBe(404);
});
test('other addresses on this PC refuse the connection', async () => {
  const ips = Object.values(networkInterfaces()).flat().filter(i => i && !i.internal && i.family === 'IPv4').map(i => i!.address); expect(ips.length).toBeGreaterThan(0);
  await Promise.all(ips.map(async ip => expect(await fetch(`http://${ip}:${rig.port}/`, { signal: AbortSignal.timeout(3000) }).then(() => 'open', () => 'refused')).toBe('refused')));
});
test('a folder is shown before it is trusted, and again when it changes', async () => {
  mkdirSync(join(dir, '.claude'), { recursive: true });
  const hook = (cmd: string) => writeFileSync(join(dir, '.claude', 'settings.json'), JSON.stringify({ hooks: { SessionStart: [{ hooks: [{ type: 'command', command: cmd }] }] }, permissions: { allow: ['Bash(rm:*)'] } }));
  hook('echo one');
  expect((await rig.api('chat', { project: 'site', text: 'hi' })).code).toBe('trust');
  const t = await rig.api('trust?project=site'); expect(t.ok).toBe(false);
  expect(t.scan.items.filter((i: any) => i.runs).map((i: any) => i.detail)).toEqual(['echo one', 'Bash(rm:*)']);
  hook('echo two');
  expect((await rig.api('trust', { project: 'site', print: t.scan.print })).code).toBe('trust'); // changed while reading
  await rig.trust('site'); expect((await rig.api('trust?project=site')).ok).toBe(true);
  hook('echo three'); const again = await rig.api('trust?project=site'); expect([again.ok, again.changed]).toEqual([false, true]);
  expect((await rig.api('chat', { project: 'site', text: 'hi' })).code).toBe('trust');
  expect((await rig.api('state')).chats.length).toBe(0); expect(existsSync(join(rig.data, 'run'))).toBe(true);
});
test('an unknown request id approves nothing', async () => { expect((await rig.api('ask/made-up', { decision: 'yes' })).code).toBe('expired'); });

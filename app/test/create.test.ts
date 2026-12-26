import { afterAll, beforeAll, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { linux } from '../server/catalog.ts';
import { killTree } from '../server/engine.ts';
import { Rig } from './rig.ts';

// A home folder of its own, so nothing is made in the owner's real ones.
const home = mkdtempSync(join(tmpdir(), 'siteplan-test-home-')), lx = `/var/tmp/siteplan-test-new-${Date.now()}`, rig = new Rig(4871), code = join(home, 'code');
rig.env = { USERPROFILE: home, HOME: home, SITEPLAN_WSL_HOME: lx };
beforeAll(async () => { await linux(`mkdir ${lx}`); mkdirSync(join(code, 'taken'), { recursive: true }); await rig.start(); }); afterAll(async () => { killTree(rig.proc.pid!); await linux(`rmdir ${lx}/* ${lx}`); });
const make = (name: any, more = {}) => rig.api('project', { name, group: 'Personal and tools', where: 'windows', ...more });
const listed = async (id: string) => (await rig.api('state')).projects.filter((p: any) => p.id === id);

test('a Windows project gets a folder, a place in the list, and is ready for a chat', async () => {
  expect((await make('Café  Menu')).id).toBe('cafe-menu'); expect(readdirSync(join(code, 'cafe-menu'))).toEqual([]);
  const [p] = await listed('cafe-menu'); expect([p.name, p.folders, p.paths, !!p.fresh]).toEqual(['Café Menu', ['code/cafe-menu'], [join(code, 'cafe-menu')], false]);
  expect((await rig.api('trust?project=cafe-menu')).ok).toBe(true);
  expect(JSON.parse(readFileSync(join(rig.data, 'projects.json'), 'utf8')).length).toBe(1);
});
test('a WSL project does the same in Linux, and a taken folder is refused there', async () => {
  expect((await make('Linux Site', { where: 'wsl', group: 'Drupal' })).id).toBe('linux-site');
  expect((await linux(`ls -d ${lx}/*`))!.trim()).toBe(`${lx}/linux-site`);
  const [p] = await listed('linux-site'); expect(p.folders).toEqual(['WSL ~/linux-site']); expect(existsSync(p.paths[0])).toBe(true); expect((await rig.api('trust?project=linux-site')).ok).toBe(true);
  await linux(`mkdir ${lx}/busy`); expect((await make('Busy', { where: 'wsl' })).error).toContain('already a folder'); expect(await listed('busy')).toEqual([]);
});
test('bad, taken and hostile names create nothing', async () => {
  const before = readdirSync(code).sort(), n = (await rig.api('state')).projects.length;
  for (const x of ['', '   ', '!!!', '..', 'con', 'Everyday', 'Taken', 'cafe menu', 'x'.repeat(81), null]) expect([x, (await make(x)).status]).toEqual([x, 409]);
  for (const m of [{ where: 'moon' }, { group: 'nope' }]) expect((await make('Fine', m)).status).toBe(409);
  expect(readdirSync(code).sort()).toEqual(before); expect((await rig.api('state')).projects.length).toBe(n);
  // Shell and path characters are dropped, never passed on.
  expect((await make(`a'; touch pwned; '`, { where: 'wsl' })).id).toBe('a-touch-pwned'); expect((await linux(`ls ${lx}`))).not.toMatch(/^pwned$/m);
  expect((await make('../../escape')).id).toBe('escape'); expect(existsSync(join(code, 'escape'))).toBe(true);
});

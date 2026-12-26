import { expect, test } from 'bun:test';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { Database } from 'bun:sqlite';

const data = mkdtempSync(join(tmpdir(), 'siteplan-hist-')), root = join(data, 'sessions', 'C--x'); mkdirSync(root, { recursive: true });
process.env.SITEPLAN_DATA = data; process.env.SITEPLAN_SESSIONS = join(data, 'sessions'); process.env.SITEPLAN_DISTRO = 'NoSuchLinux';
writeFileSync(join(data, 'projects.json'), JSON.stringify([['blue', 'Blue Bakery', 'WSL ~/bluebakery'], ['red', 'Red Barn', 'Local Sites/red-barn'], ['green', 'Green', 'code/green-app']].map(([id, name, f]) => ({ id, name, group: '', host: '', last: '', change: '', folders: [f] }))));
const h = await import('../server/history.ts'), c = await import('../server/catalog.ts'), { redact } = await import('../server/redact.ts'), { db } = await import('../server/db.ts');

let n = 0; const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const say = (text: string, x = {}) => ({ type: 'user', message: { content: text }, timestamp: '2026-12-01T10:00:00Z', entrypoint: 'cli', cwd: 'C:\\Users\\me\\.claude', ...x });
const did = (command: string, times = 1) => Array.from({ length: times }, () => ({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command } }] }, timestamp: '2026-12-01T10:01:00Z' }));
const reply = (text: string) => ({ type: 'assistant', message: { content: [{ type: 'text', text }] }, timestamp: '2026-12-01T10:02:00Z' });
const put = (rows: any[]) => { const i = id(); writeFileSync(join(root, i + '.jsonl'), rows.map(r => JSON.stringify(r)).join('\n') + '\n{"torn'); return i; };

const blue = put([{ type: 'ai-title', aiTitle: 'Fix the menu' }, say('the menu is broken'), ...did('cd ~/bluebakery && git status', 9), reply('Fixed the zebra menu.')]);
const named = put([say('open red barn and look at the footer'), say('red barn again'), reply('ok')]);
const both = put([say('update the sites'), ...did('cd /home/me/bluebakery', 8), ...did('cat "C:\\\\Users\\\\me\\\\Local Sites\\\\red-barn\\\\x"', 7)]);
const vague = put([say('what is a good name for a cat?'), reply('Miso.')]);
const mixed = put([say('hello'), ...did('ls ~/bluebakery', 2), ...did('ls /code/green-app', 2)]);
const job = put([say('── CURRENT MEMORY STATE (curate)', { entrypoint: 'sdk-cli' })]);
const temp = put([say('test', { cwd: 'C:\\Users\\me\\AppData\\Local\\Temp\\x' })]);
const secret = put([say('<system-reminder>hidden</system-reminder>red barn: the password is Tr0ub4dor&3x and key sk-' + 'ant-api03-abcdefghijklmnopqrstuv'), reply('Link: https://x.site/user/reset/1/1797544319/tsi7abcDEFghiJKLmnoPQR and postgres://u:hunter22@db/x')]);

test('sessions are filed by the folders they touched, and left unfiled when unsure', async () => {
  expect(await h.importAll()).toEqual({ files: 8, changed: 8 });
  const by = Object.fromEntries(h.past().map(s => [s.id, s.projects]));
  expect(by).toEqual({ [blue]: ['blue'], [named]: ['red'], [both]: ['blue', 'red'], [vague]: [], [mixed]: [], [secret]: ['red'] });
  expect([job, temp].map(i => h.transcript(i).length)).toEqual([0, 0]);
});
test('the fuller of two copies of a session is used, every time', async () => {
  const early = join(data, 'sessions', 'D--moved'); mkdirSync(early); writeFileSync(join(early, blue + '.jsonl'), JSON.stringify(say('an early copy')) + '\n');
  for (let i = 0; i < 3; i++) { expect(await h.importAll()).toEqual({ files: 8, changed: 0 }); expect(h.past().find(s => s.id === blue)!.title).toBe('Fix the menu'); }
});
test('importing again adds nothing, and the originals are untouched', async () => {
  const count = () => (db.query('SELECT COUNT(*) n FROM said').get() as any).n, a = count(), f = join(root, blue + '.jsonl'), was = readFileSync(f, 'utf8');
  expect((await h.importAll()).changed).toBe(0); expect(count()).toBe(a);
  writeFileSync(f, was.replace('{"torn', JSON.stringify(reply('One more line.')) + '\n')); expect((await h.importAll()).changed).toBe(1); expect(count()).toBe(a + 1);
});
test('keys, passwords and login links are never stored', () => {
  const all = JSON.stringify([h.transcript(secret), h.past()]); for (const s of ['Tr0ub4dor', 'sk-ant', 'tsi7abc', 'hunter22', 'hidden']) expect(all).not.toContain(s);
  for (const s of ['the password field is empty', 'set a token budget', 'git show 0c66ef8449c07e76', 'https://x.com/?page=2']) expect(redact(s)).toBe(s);
  expect(readFileSync(join(data, 'siteplan.db')).includes('Tr0ub4dor')).toBe(false);
});
test('search finds what was said', () => { expect(h.search('zebra').map(x => x.session)).toEqual([blue]); expect(h.search('zeb')[0].session).toBe(blue); for (const q of ['"', 'a* OR', "'); DROP", '']) expect(() => h.search(q)).not.toThrow(); });
test('the owner’s filing survives a new import', async () => {
  expect(h.refile(vague, ['nope'])).toBe(false); expect(h.refile(vague, ['green'])).toBe(true);
  writeFileSync(join(root, vague + '.jsonl'), [say('red barn red barn'), ...did('ls ~/bluebakery', 20)].map(r => JSON.stringify(r)).join('\n')); await h.importAll();
  expect(h.past().find(s => s.id === vague)!.projects).toEqual(['green']);
});
test('a deleted copy stays deleted', async () => { h.forget(both); await h.importAll(); expect(h.past().some(s => s.id === both)).toBe(false); expect(h.transcript(both)).toEqual([]); expect(existsSync(join(root, both + '.jsonl'))).toBe(true); });
test('a backup restores what was there', () => {
  const f = h.backup('2026-01-01'), to = mkdtempSync(join(tmpdir(), 'siteplan-back-')); writeFileSync(join(to, 'siteplan.db'), 'damaged'); h.restore(f, to);
  const r = new Database(join(to, 'siteplan.db')); expect((r.query('SELECT COUNT(*) n FROM said').get() as any).n).toBe((db.query('SELECT COUNT(*) n FROM said').get() as any).n); expect((r.query('PRAGMA integrity_check').get() as any).integrity_check).toBe('ok'); r.close();
});
test('Linux not answering keeps its projects, and new folders can be joined to a project', async () => {
  const { setMeta } = await import('../server/db.ts'); const f = (folder: string) => ({ folder, group: 'Drupal', host: 'Pantheon', last: '2026-12-02', change: 'x', branch: 'main' });
  setMeta('found', JSON.stringify({ 'WSL ~/bluebakery': f('WSL ~/bluebakery'), 'WSL ~/blue-copy': f('WSL ~/blue-copy') }));
  expect((await c.rescan()).wsl).toBe(false); expect(c.projects().find(p => p.id === 'blue')).toMatchObject({ last: '2026-12-02', branch: 'main' });
  expect(c.projects().find(p => p.id === 'blue-copy')!.fresh).toBe(true); expect(c.adopt('blue-copy', 'blue')).toBe(true);
  expect(c.projects().some(p => p.id === 'blue-copy')).toBe(false); expect(c.projects().find(p => p.id === 'blue')!.folders).toHaveLength(2);
}, 40000);

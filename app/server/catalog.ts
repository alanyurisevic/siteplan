/**
 * Projects: the owner's list (names and which copies belong together) kept in projects.json,
 * refreshed from what is on disk. Only files are read; no project code or git command is run.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync, renameSync } from 'fs';
import { spawn } from 'child_process';
import { join } from 'path';
import { DATA, HOME } from './config.ts';
import { getMeta, setMeta } from './db.ts';

export type Project = { id: string; name: string; group: string; host: string; last: string; change: string; folders: string[]; paths: (string | null)[]; branch?: string; fresh?: boolean };
type Found = { folder: string; group: string; host: string; last: string; change: string; branch: string };
const LIST = join(DATA, 'projects.json'), DISTRO = process.env.SITEPLAN_DISTRO || 'Ubuntu';
const wslHome = () => process.env.SITEPLAN_WSL_HOME || getMeta('wslHome') || '/home/user'; // replaced by the real one at the first scan

export function real(f: string): string | null {
  if (f.startsWith('WSL ~/')) return `\\\\wsl.localhost\\${DISTRO}${wslHome().replace(/\//g, '\\')}\\${f.slice(6)}`;
  return f.startsWith('Local Sites/') || f.startsWith('code/') ? join(HOME, f) : null;
}
const list = (): Project[] => (existsSync(LIST) ? (JSON.parse(readFileSync(LIST, 'utf8')) as Project[]).map(p => ({ ...p, paths: p.paths ?? p.folders.map(real) })) : []);
const save = (l: Project[]) => { writeFileSync(LIST + '.new', JSON.stringify(l, null, 1)); renameSync(LIST + '.new', LIST); };

export function projects(): Project[] {
  const seen = JSON.parse(getMeta('found') || '{}') as Record<string, Found>, own = list(), known = new Set(own.flatMap(p => p.folders));
  const out = own.map(p => {
    const f = p.folders.map(x => seen[x]).filter(Boolean).sort((a, b) => (a.last < b.last ? 1 : -1))[0];
    return f && f.last > p.last ? { ...p, last: f.last, change: f.change, branch: f.branch } : { ...p, branch: f?.branch };
  });
  for (const f of Object.values(seen)) if (!known.has(f.folder)) out.push({ id: idOf(f.folder), name: f.folder.split('/').pop()!, group: f.group, host: f.host, last: f.last, change: f.change, folders: [f.folder], paths: [real(f.folder)], branch: f.branch, fresh: true });
  return out;
}
const idOf = (folder: string) => folder.toLowerCase().replace(/^(wsl ~|local sites|code)\//, '').replace(/[^a-z0-9]+/g, '-');
export const folderOf = (id: string, n = 0) => { const p = projects().find(p => p.id === id); return p ? p.paths.filter(Boolean)[n] ?? null : null; };

/** The owner's answer for a folder that turned up: a project of its own, or another copy of one. */
export function adopt(id: string, into: string | null) {
  const all = projects(), p = all.find(x => x.id === id && x.fresh); if (!p) return false;
  const own = list(), t = into ? own.find(x => x.id === into) : null; if (into && !t) return false;
  if (t) { t.folders.push(...p.folders); t.paths = t.folders.map(real); } else own.push({ ...p, fresh: undefined });
  save(own); return true;
}

const HOSTS: [RegExp, string][] = [[/drush\.in/, 'Pantheon'], [/wpengine/, 'WP Engine'], [/github\.com/, 'GitHub'], [/bitbucket/, 'Bitbucket'], [/gitlab/, 'GitLab']];
const hostOf = (config: string) => HOSTS.find(([r]) => r.test((config.match(/\[remote "origin"\][^[]*/) || [''])[0]))?.[1] ?? 'No remote';
function lastOf(log: string) {
  const l = log.trim().split('\n').reverse().find(x => /\t(commit|merge|pull|clone|rebase)/.test(x)), m = l?.match(/> (\d+) [+-]\d+\t(.*)$/);
  if (!m) return { last: '', change: '' };
  const d = new Date(+m[1] * 1000), what = m[2].replace(/^(commit|merge|pull|rebase)[^:]*: /, '');
  return { last: new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10), change: /^clone/.test(m[2]) ? 'Copied to this PC' : what.slice(0, 140) };
}
const describe = (folder: string, group: string, config: string, head: string, log: string): Found => ({ folder, group, host: hostOf(config), branch: head.trim().replace('ref: refs/heads/', '').slice(0, 80), ...lastOf(log) });

function windows(root: string, prefix: string): Found[] {
  const out: Found[] = [], read = (f: string) => { try { return readFileSync(f, 'utf8'); } catch { return ''; } };
  for (const e of existsSync(root) ? readdirSync(root, { withFileTypes: true }) : []) {
    if (!e.isDirectory() || e.name.startsWith('.')) continue;
    const d = join(root, e.name), g = [d, join(d, 'app/public'), join(d, 'app/public/wp-content')].map(x => join(x, '.git')).find(x => existsSync(x) && statSync(x).isDirectory()) || '';
    const group = existsSync(join(d, 'app/public/wp-content')) || existsSync(join(d, 'wp-content')) ? 'WordPress' : existsSync(join(d, 'web/core')) || existsSync(join(d, 'pantheon.yml')) ? 'Drupal' : 'Personal and tools';
    out.push(describe(prefix + e.name, group, g && read(join(g, 'config')), g && read(join(g, 'HEAD')), g && read(join(g, 'logs/HEAD'))));
  }
  return out;
}
/** One quick listing made inside Linux, since reading it file by file from Windows is slow and can hang. */
const PROBE = `echo "$HOME"; cd "$HOME" || exit 1; for d in */; do d=\${d%/}; k=; [ -d "$d/web/core" ] || [ -f "$d/pantheon.yml" ] && k=Drupal; [ -d "$d/wp-content" ] && k=WordPress; [ -z "$k" ] && { [ -d "$d/.git" ] || [ -d "$d/.ddev" ]; } && k="Personal and tools"; [ -z "$k" ] && continue
printf '\\036%s\\037%s\\037%s\\037%s\\037%s' "$d" "$k" "$(cat "$d/.git/config" 2>/dev/null | tr -d '\\036\\037')" "$(cat "$d/.git/HEAD" 2>/dev/null | tr -d '\\036\\037')" "$(tail -n 40 "$d/.git/logs/HEAD" 2>/dev/null | tr -d '\\036\\037')"; done`;
export function linux(script: string, ms = 25_000, distro = DISTRO): Promise<string | null> {
  return new Promise(done => {
    const p = spawn('wsl.exe', ['-d', distro, '-e', 'bash', '-s'], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] }); let out = '';
    const t = setTimeout(() => { p.kill(); done(null); }, ms);
    p.stdout.setEncoding('utf8'); p.stdout.on('data', d => { out += d; }); p.stdin.on('error', () => {}); p.stdin.end(script);
    p.on('error', () => { clearTimeout(t); done(null); }); p.on('close', c => { clearTimeout(t); done(c === 0 ? out : null); });
  });
}
/** Starts Linux if it is asleep, so opening a project there can't freeze the app. */
export const awake = async (distro: string) => (await linux('echo ok', 25_000, distro)) !== null;

export async function rescan(): Promise<{ wsl: boolean }> {
  const old = JSON.parse(getMeta('found') || '{}') as Record<string, Found>, out: Record<string, Found> = {}, keep = (l: Found[]) => { for (const f of l) out[f.folder] = f; };
  keep(windows(join(HOME, 'code'), 'code/')); keep(windows(join(HOME, 'Local Sites'), 'Local Sites/'));
  const t = await linux(PROBE);
  if (t) {
    const [home, ...rows] = t.split('\x1e'); setMeta('wslHome', home.trim());
    keep(rows.map(r => { const [d, k, c, h, l] = r.split('\x1f'); return describe('WSL ~/' + d, k, c, h, l); }));
  } else keep(Object.values(old).filter(f => f.folder.startsWith('WSL'))); // not answering: keep what was known
  setMeta('found', JSON.stringify(out)); return { wsl: !!t };
}

export const GROUPS = ['Drupal', 'WordPress', 'Webflow and custom', 'Personal and tools'];
export const folderName = (name: string) => name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '');
/** Makes an empty folder and lists it. Returns the new project, or a sentence saying what is wrong. */
export async function createProject(b: any): Promise<Project | string> {
  const name = String(b.name ?? '').replace(/\s+/g, ' ').trim(), dir = folderName(name), wsl = b.where === 'wsl';
  if (!name || name.length > 80) return 'Give the project a name of up to 80 characters.';
  if (!/^[a-z0-9][a-z0-9-]*$/.test(dir)) return 'Use at least one letter or number from A to Z in the name.';
  if (/^(con|prn|aux|nul|com\d|lpt\d|everyday)$/.test(dir)) return `Windows or Siteplan already uses the name “${dir}”. Choose another.`;
  if (b.where !== 'windows' && !wsl) return 'Choose where the folder goes.';
  if (!GROUPS.includes(b.group)) return 'Choose what kind of project it is.';
  if (projects().some(p => p.id === dir || p.name.toLowerCase() === name.toLowerCase())) return `There is already a project called “${name}”.`;
  const taken = `There is already a folder called “${dir}” there.`;
  if (wsl) {
    // The name holds only a to z, 0 to 9 and dashes by now, so it can't be read as anything but a name.
    const t = await linux(`cd "${process.env.SITEPLAN_WSL_HOME || '$HOME'}" || exit 1; pwd; if [ -e '${dir}' ]; then echo taken; else mkdir '${dir}' && echo made; fi`), [home, did] = (t || '').trim().split('\n');
    if (!t) return 'WSL isn’t answering, so nothing was created. Try again in a minute.';
    if (did === 'taken') return taken; if (did !== 'made') return 'WSL couldn’t create that folder.';
    if (!process.env.SITEPLAN_WSL_HOME) setMeta('wslHome', home);
  } else {
    const root = join(HOME, 'code'), full = join(root, dir); if (existsSync(full)) return taken;
    mkdirSync(root, { recursive: true }); mkdirSync(full);
  }
  const d = new Date(), folder = (wsl ? 'WSL ~/' : 'code/') + dir;
  const p: Project = { id: dir, name, group: b.group, host: 'No remote', last: new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10), change: 'Created in Siteplan', folders: [folder], paths: [real(folder)] };
  save([...list(), p]); return p;
}

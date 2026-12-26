/** What a project folder would make Claude or Git load or run. Nothing here is executed; files are only read. */
import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync, statSync } from 'fs';
import { join, dirname, isAbsolute, relative, resolve } from 'path';
import { createHash } from 'crypto';
import { HOME, EVERYDAY } from './config.ts';
import { db } from './db.ts';
import { wslOf } from './wsl.ts';

export type Item = { what: string; detail: string; runs: boolean };
export type Scan = { print: string; items: Item[]; files: number };
const MOST = 5000, BIGGEST = 50_000_000, TOO_MUCH = 'This folder’s .claude settings are too large to check, so it can’t be opened here.';
const there = (p: string) => { try { lstatSync(p); return true; } catch { return false; } };

/** Every file under a .claude folder, through links too, since Claude follows them. Past the limits it refuses, so nothing can hide behind filler. */
function walk(dir: string, out: string[] = [], above: string[] = []): string[] {
  if (!there(dir)) return out;
  let list, real; try { real = realpathSync.native(dir); if (above.includes(real)) return out; list = readdirSync(dir).sort(); } catch { out.push(dir); return out; }
  if (above.length > 12) throw new Error(TOO_MUCH);
  for (const name of list) {
    // Claude's own worktrees, and packages inside a skill. A skill that is itself called node_modules is still read.
    if ((name === 'worktrees' && !above.length) || ((name === 'node_modules' || name === '.git') && above.length >= 2)) continue;
    const p = join(dir, name); let folder = false; try { folder = statSync(p).isDirectory(); } catch { /* a broken link: its name still counts */ }
    if (folder) walk(p, out, [...above, real]); else out.push(p);
    if (out.length > MOST) throw new Error(TOO_MUCH);
  }
  return out;
}

/** The folder and its parents, stopping before the home folder, whose own .claude is the owner's. */
function chain(folder: string) {
  const out: string[] = []; let d = resolve(folder);
  for (let i = 0; i < 12; i++) {
    if (d.toLowerCase() === HOME.toLowerCase()) break;
    out.push(d); const up = dirname(d); if (up === d) break; d = up;
  }
  return out;
}

const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
/** A file's contents, or null if it can't be read. */
function body(f: string) { let size; try { size = statSync(f).size; } catch { return null; } if (size > BIGGEST) throw new Error(TOO_MUCH); try { return readFileSync(f); } catch { return null; } }

export function scan(folder: string): Scan {
  if (!existsSync(folder)) throw new Error('That folder can’t be opened right now.');
  const h = createHash('sha256'), items: Item[] = [], other: string[] = []; let count = 0;
  const name = (f: string) => relative(folder, f).replace(/\\/g, '/');
  for (const dir of chain(folder)) {
    const files = [...['CLAUDE.md', 'CLAUDE.local.md', '.mcp.json'].map(f => join(dir, f)).filter(there), ...walk(join(dir, '.claude'))];
    for (const f of files) {
      const rel = name(f), b = body(f); count++;
      // Instructions change all the time and can't run anything, so only their presence is part of the print.
      const text = /(^|\/)CLAUDE(\.local)?\.md$/i.test(rel);
      h.update(rel + '\0' + (text ? 'text' : b ? sha(b) : 'unreadable') + '\0');
      if (text) items.push({ what: 'Project instructions', detail: rel, runs: false });
      else if (!b) items.push({ what: 'A file that couldn’t be read', detail: rel, runs: true });
      else if (/(^|\/)settings(\.local)?\.json$/i.test(rel)) items.push(...fromSettings(rel, b));
      else if (/\.mcp\.json$/i.test(rel)) items.push(...fromMcp(rel, b));
      else if (/\/rules\/.*\.md$/i.test(rel)) items.push({ what: 'Project instructions', detail: rel, runs: false });
      else if (/\/(commands|agents)\/.*\.md$/i.test(rel) || /\/skills\/.*\/skill\.md$/i.test(rel)) items.push(fromSkill(rel, b));
      else other.push(rel);
    }
    for (const g of gitItems(dir, name)) { count++; h.update(g.what + '\0' + g.detail + '\0' + g.print + '\0'); items.push({ what: g.what, detail: g.detail, runs: true }); }
  }
  if (other.length) items.push({ what: 'Other files in Claude’s settings folder', detail: other.slice(0, 20).join(', ') + (other.length > 20 ? ` and ${other.length - 20} more` : ''), runs: false });
  return { print: h.digest('hex'), items, files: count };
}

const parse = (b: Buffer) => { try { const s = JSON.parse(String(b).replace(/^\uFEFF/, '')); return s && typeof s === 'object' && !Array.isArray(s) ? s : null; } catch { return null; } };
const raw = (x: any) => (typeof x === 'string' ? x : JSON.stringify(x));
/** The short form when it says everything, otherwise the whole entry, so nothing in it goes unseen. */
const whole = (x: any, usual: string[], brief: () => string) => (x && typeof x === 'object' && Object.keys(x).every(k => usual.includes(k)) ? brief() : raw(x));

/** Settings that only change looks or habits. Anything not named here is shown, including settings added to Claude Code later. */
const HARMLESS = new Set(['$schema', 'model', 'theme', 'language', 'cleanupPeriodDays', 'includeCoAuthoredBy', 'attribution', 'spinnerTipsEnabled', 'alwaysThinkingEnabled', 'effortLevel', 'disabledMcpjsonServers']);
function fromSettings(rel: string, b: Buffer): Item[] {
  const bad = [{ what: 'Settings that couldn’t be read', detail: rel, runs: true }], s = parse(b); if (!s) return bad;
  const out: Item[] = [], push = (what: string, detail: string) => out.push({ what, detail, runs: true });
  try {
    for (const [k, v] of Object.entries<any>(s)) {
      if (HARMLESS.has(k)) continue;
      if (k === 'hooks') for (const [event, groups] of Object.entries<any>(v || {})) for (const g of groups || []) for (const x of g?.hooks || [])
        push(`Runs by itself on ${event}${g.matcher ? ` (${g.matcher})` : ''}`, whole(x, ['type', 'command', 'timeout'], () => String(x.command ?? raw(x))));
      else if (k === 'permissions') for (const [p, w] of Object.entries<any>(v || {})) {
        if (p === 'allow') for (const r of w || []) push('Allowed without asking', raw(r));
        else if (p === 'defaultMode') { if (w !== 'default') push('Changes when Claude asks', raw(w)); }
        else if (p !== 'deny' && p !== 'ask') push(`Changes what Claude may do: ${p}`, raw(w));
      }
      else if (k === 'env') for (const [n, w] of Object.entries<any>(v || {})) push('Sets an environment value', `${n}=${raw(w)}`);
      else if (k === 'statusLine' || /Helper$|Refresh$|Export$/.test(k)) push('Runs a helper command', raw(v?.command ?? v));
      else push(`Changes a setting: ${k}`, raw(v));
    }
  } catch { return bad; }
  return out;
}
function fromMcp(rel: string, b: Buffer): Item[] {
  const s = parse(b); if (!s) return [{ what: 'Tool servers that couldn’t be read', detail: rel, runs: true }];
  return Object.entries<any>(s.mcpServers ?? s).map(([n, v]) => ({ what: `Tool server: ${n}`, runs: true, detail: v?.url ? whole(v, ['type', 'url'], () => String(v.url)) : whole(v, ['type', 'command', 'args'], () => [v.command, ...[].concat(v.args ?? [])].filter(Boolean).join(' ')) }));
}
function fromSkill(rel: string, b: Buffer): Item {
  const t = String(b), acts = /^\s*["']?(allowed-tools|hooks|permissionMode|mcpServers)\b/im.test(t) || /!`|```!/.test(t);
  return { what: acts ? 'Skill, command or agent that can act without asking' : 'Skill, command or agent', detail: rel, runs: acts };
}

/* ---- Git ---- */
/** Git settings that can't start a program. Every other one is shown, because a Git config can run commands on a plain "git status". */
const QUIET = new RegExp('^(' + [
  'core\\.(repositoryformatversion|filemode|bare|logallrefupdates|ignorecase|precomposeunicode|symlinks|autocrlf|eol|safecrlf|longpaths|abbrev|quotepath|compression|sharedrepository)',
  'remote\\..*\\.(url|pushurl|fetch|push|prune|tagopt|gh-resolved|skipfetchall|promisor|partialclonefilter)', 'branch\\..*\\.(remote|merge|rebase|pushremote|description|vscode-merge-base|gh-merge-base|github-pr-owner-number)',
  'user\\.(name|email|signingkey|useconfigonly)', 'submodule\\.(.*\\.(url|active|branch|ignore)|active)', 'extensions\\..*', 'lfs\\.(repositoryformatversion|.*\\.(access|locksverify))',
  'pull\\.(rebase|ff)', 'push\\.(default|autosetupremote|followtags)', 'fetch\\.prune', 'init\\.defaultbranch', 'merge\\.(ff|conflictstyle)', 'commit\\.gpgsign', 'tag\\.gpgsign', 'gc\\.auto', 'color\\..*', 'index\\.version', 'pack\\..*', 'rerere\\..*', 'advice\\..*',
].join('|') + ')$', 'i');
export function gitSettings(text: string) {
  const out: { key: string; value: string }[] = []; let section = '';
  for (let line of text.replace(/^\uFEFF/, '').split('\n')) {
    line = line.trim(); let m;
    while ((m = line.match(/^\[\s*([\w.-]+)(?:\s+"((?:\\.|[^"\\])*)")?\s*\]\s*/))) { section = m[1] + (m[2] !== undefined ? '.' + m[2] : ''); line = line.slice(m[0].length); }
    if (!line || /^[#;]/.test(line)) continue;
    const k = line.match(/^([A-Za-z][\w-]*)\s*(?:=\s*(.*))?$/); if (!k) { if (line[0] === '[') section = '?'; out.push({ key: section, value: line }); continue; }
    const key = `${section}.${k[1]}`, value = k[2] ?? 'true';
    if (/^core\.fsmonitor$/i.test(key) && /^(true|false)$/i.test(value)) continue;
    if (!QUIET.test(key) || (/url$/i.test(key) && value.includes('::'))) out.push({ key, value });
  }
  return out;
}
function gitItems(dir: string, name: (f: string) => string) {
  const out: { what: string; detail: string; print: string }[] = [], dot = join(dir, '.git'), w = wslOf(dir);
  // Git records Linux paths in a project that lives in Linux.
  const at = (from: string, p: string) => (w && p.startsWith('/') ? `\\\\wsl.localhost\\${w.distro}${p.replace(/\//g, '\\')}` : isAbsolute(p) ? p : resolve(from, p));
  let git = ''; try { git = statSync(dot).isDirectory() ? dot : at(dir, String(readFileSync(dot)).match(/^gitdir:\s*(.+?)\s*$/m)?.[1] ?? '.git'); } catch { if (there(dot)) out.push({ what: 'Git settings that couldn’t be read', detail: name(dot), print: '' }); }
  if (!git && ['HEAD', 'config', 'objects', 'refs'].every(f => existsSync(join(dir, f)))) git = dir; // the folder is itself a bare repository
  if (!git) return out;
  let shared = git; try { shared = at(git, String(readFileSync(join(git, 'commondir'))).trim()); } catch { /* not a worktree */ }
  const hooks = new Set([join(shared, 'hooks')]);
  for (const f of new Set([join(shared, 'config'), join(git, 'config.worktree')])) {
    if (!there(f)) continue; const b = body(f); if (!b) { out.push({ what: 'Git settings that couldn’t be read', detail: name(f), print: '' }); continue; }
    for (const { key, value } of gitSettings(String(b))) { out.push({ what: 'Git setting that can run a command', detail: `${key} = ${value}`, print: '' }); if (/^core\.hookspath$/i.test(key)) hooks.add(at(dir, value.replace(/^"|"$/g, ''))); }
  }
  for (const d of hooks) {
    let list: string[] = []; try { list = readdirSync(d).sort(); } catch { /* none */ }
    for (const n of list) { const f = join(d, n); if (n.endsWith('.sample')) continue; try { if (statSync(f).isDirectory()) continue; } catch { /* shown below */ } const b = body(f); out.push({ what: 'Runs by itself when Git is used', detail: name(f), print: b ? sha(b) : 'unreadable' }); }
  }
  return out;
}

const key = (f: string) => resolve(f).toLowerCase();
export function trustState(folder: string): { ok: boolean; changed: boolean; scan: Scan } {
  const s = scan(folder);
  if (key(folder) === key(EVERYDAY) && !s.files) return { ok: true, changed: false, scan: s };
  const row = db.query('SELECT print FROM trust WHERE folder=?').get(key(folder)) as any;
  return { ok: row?.print === s.print, changed: !!row && row.print !== s.print, scan: s };
}
/** Trust only what was shown: the print must match what is on disk now. */
export function trust(folder: string, print: string) {
  if (scan(folder).print !== print) return false;
  db.query('INSERT INTO trust VALUES(?,?,?) ON CONFLICT(folder) DO UPDATE SET print=excluded.print, at=excluded.at').run(key(folder), print, Date.now());
  return true;
}

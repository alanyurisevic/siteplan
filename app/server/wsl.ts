/** Projects that live in Linux: every shell command runs there, never with Windows' own git, php or node. */
export type Wsl = { distro: string; path: string };

export function wslOf(folder: string): Wsl | null {
  const m = folder.replace(/\//g, '\\').match(/^\\\\wsl(?:\.localhost|\$)\\([^\\]+)(\\.*)?$/i);
  return m ? { distro: m[1], path: (m[2] || '\\').replace(/\\/g, '/') } : null;
}
const q = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

export function wrap(cmd: string, w: Wsl) {
  let end = 'SITEPLAN_END'; while (cmd.split('\n').some(l => l.trim() === end)) end += '_';
  // The script is read whole before it runs, so a command that reads input can't swallow the rest of it.
  // WSL itself only warns when the folder is missing and runs the command elsewhere, so the folder is entered here or nothing runs.
  return `MSYS_NO_PATHCONV=1 wsl.exe -d ${q(w.distro)} --cd / -e bash -lc 'cd -- "$0" || exit 97; eval "$(cat)" </dev/null' ${q(w.path)} <<'${end}'\n${cmd}\n${end}`;
}

const PLAIN = new Set(['ls', 'pwd', 'cat', 'head', 'tail', 'wc', 'grep', 'stat', 'file', 'du']);
const GIT = new Set(['status', 'log', 'diff', 'show', 'rev-parse', 'ls-files', 'blame', 'shortlog']);
/**
 * Commands that only read inside the project, which Claude Code itself never asks about. Anything unusual asks:
 * joined commands, redirects, variables, wildcards, quotes, or a path outside the project.
 */
export function readsOnly(cmd: string) {
  const c = cmd.trim();
  if (!c || !/^[\w ./:=,@+-]+$/.test(c)) return false;
  const a = c.split(/ +/), [bin, ...rest] = a;
  const words = bin === 'git' ? rest.slice(1) : rest;
  if (words.some(w => /(^|[=:])\//.test(w) || w.split(/[/=:]/).includes('..') || /(^|[/:=])\.env|settings(\.\w+)?\.php|wp-config|\.ssh|id_(rsa|ed25519)|credentials|auth\.json|\.(npmrc|netrc|pgpass|my\.cnf|pem|key|p12)\b/i.test(w))) return false;
  // A search through the whole project would print those same files.
  if (bin === 'grep' && words.some(w => /^-[A-Za-z]*[rR]|^--(dereference-)?recursive/.test(w)) && (words.filter(w => w[0] !== '-').length < 2 || words.some(w => /^\.?\/*$|^\.\/\.?$/.test(w)))) return false;
  if (bin === 'git') return GIT.has(rest[0]) && !words.some(w => /^--(output|ext-diff|textconv|contents|no-index|git-dir|work-tree|exec-path)/.test(w) || /^-[A-Za-z]*[oO]/.test(w));
  return PLAIN.has(bin) && !words.some(w => /^--(files0-from|file|exclude-from|include-from|magic-file|files-from|compile)/.test(w) || (/^-[A-Za-z]*[fmCF]/.test(w) && (bin === 'grep' || bin === 'file' || bin === 'tail')));
}

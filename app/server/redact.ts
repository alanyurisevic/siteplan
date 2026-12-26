/** Keys and passwords are taken out before a past session, a tool's output or an answered request is stored. A best effort: it knows common formats, not every one. */
const RULES: [RegExp, string][] = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g, '[key removed]'],
  [/\b(sk-[\w-]{16,}|gh[pousr]_\w{20,}|github_pat_\w{20,}|glpat-[\w-]{16,}|xox[abeoprs]-[\w-]{10,}|fig[a-z]_[\w-]{20,}|AKIA[0-9A-Z]{16}|AIza[\w-]{30,}|npm_\w{30,}|[rs]k_(live|test)_\w{16,}|whsec_\w{16,})/g, '[key removed]'],
  [/\beyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]*/g, '[token removed]'],
  [/(\bBearer\s+)[\w.~+/=-]{12,}/gi, '$1[token removed]'],
  [/(\bAuthorization["']?\s*[:=]\s*["']?Basic\s+)[\w+/=-]{6,}/gi, '$1[password removed]'],
  [/(\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@]+:)[^\s@/]+(@)/gi, '$1[password removed]$2'],
  // WordPress: define('DB_PASSWORD', '…') and the salts.
  [/(\bdefine\s*\(\s*["'][A-Z0-9_]*(?:PASSWORD|PASS|KEY|SALT|SECRET|TOKEN)["']\s*,\s*)(["'])[^\n]*?\2(\s*[,)])/gi, '$1$2[removed]$2$3'],
  // A quoted value, spaces included.
  [/(\b[\w-]*(?:password|passwd|pwd|passphrase|_pass|secret|secret[_-]?key|private[_-]?key|hash_salt|api[_-]?key|access[_-]?key|token)\b["']?\]?\s*(?:[:=]|=>)\s*)(["'`])(?!\$|\[)[^\n"'`]{6,}\2/gi, '$1$2[removed]$2'],
  [/(\b[\w-]*(?:password|passwd|pwd|passphrase|_pass|secret|secret[_-]?key|private[_-]?key|hash_salt|api[_-]?key|access[_-]?key|auth[_-]?token|machine[_-]?token|access[_-]?token)\b["']?\]?\s*(?:[:=]|=>|\bis\b)\s*["'`]?)(?!\[|\$|process\.|true\b|false\b|null\b)([^\s"'`,;)]{6,})/gi, '$1[removed]'],
  [/(\b[\w-]*token["']?\s*[:=]\s*)(?!\[|\$)[\w.~+/=-]{20,}/gi, '$1[removed]'],
  [/(\/user\/reset\/\d+\/\d+\/)[\w-]+/g, '$1[login link removed]'],
  [/([?&](?:code|state|token|sig|signature|access_token|refresh_token|key|code_challenge)=)[^&\s"')\]]{8,}/gi, '$1[removed]'],
  [/(--(?:password|pass|token|machine-token|secret)[= ])[^\s"']{4,}/gi, '$1[removed]'],
  [/(\bmysql(?:dump|admin)?\b[^\n|;]*?\s-p)(?!\s)("[^"\n]*"|'[^'\n]*'|[^\s"']{3,})/g, '$1[removed]'],
  [/(\bsshpass\s+-p\s*)("[^"\n]*"|'[^'\n]*'|\S+)/g, '$1[removed]'],
  [/(\bcurl\b[^\n|;]*?\s(?:-u|--user)[= ]?["']?[^\s:"']+:)[^\s"']{3,}/g, '$1[removed]'],
];
export const redact = (s: string) => RULES.reduce((t, [r, w]) => t.replace(r, w), s);

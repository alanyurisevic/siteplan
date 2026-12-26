/** Opens Siteplan: starts the server if it isn't running, then opens a one-time link in a window of its own. */
import { spawn } from 'child_process';
import { existsSync } from 'fs';
import { join } from 'path';
import { KEY, HOST, PORT } from './server/config.ts';

const link = () => fetch(`http://127.0.0.1:${PORT}/launch`, { method: 'POST', headers: { host: HOST, 'x-siteplan-key': KEY } }).then(r => (r.ok ? (r.json() as Promise<{ url: string }>) : null)).then(j => j?.url, () => undefined);
let url = await link();
if (!url) {
  spawn(process.execPath, [join(import.meta.dir, 'server', 'index.ts')], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  for (let i = 0; i < 40 && !url; i++) { await Bun.sleep(250); url = await link(); }
}
if (!url) { console.error(`Siteplan couldn't start. Another program may be using port ${PORT}.`); await Bun.sleep(8000); process.exit(1); }
if (process.argv.includes('--print')) console.log(url); else {
  // Chrome or Edge can show a page without tabs or an address bar. Any other browser opens it as a normal tab.
  const at = (p: string) => [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA].filter(Boolean).map(d => join(d!, p)).find(existsSync), browser = at('Google/Chrome/Application/chrome.exe') || at('Microsoft/Edge/Application/msedge.exe');
  const [cmd, args] = browser ? [browser, [`--app=${url}`]] : ['rundll32', ['url.dll,FileProtocolHandler', url]];
  spawn(cmd, args, { detached: true, stdio: 'ignore' }).unref();
}

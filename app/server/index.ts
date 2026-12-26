import { join, normalize, sep } from 'path';
import { existsSync, writeFileSync } from 'fs';
import { timingSafeEqual, createHmac, randomBytes } from 'crypto';
import type { ServerWebSocket } from 'bun';
import { DATA, EVERYDAY, HOST, KEY, ORIGIN, PORT } from './config.ts';
import { getMeta } from './db.ts';
import * as engine from './engine.ts';
import { scan, trust, trustState } from './trust.ts';
import { adopt, awake, createProject, folderOf, projects } from './catalog.ts';
import * as history from './history.ts';
import { brief, record } from './brief.ts';
import { addTask, dropTask, editTask, tasks } from './tasks.ts';
import { wslOf } from './wsl.ts';
import { imageFile, readImages } from './images.ts';

const DIST = join(import.meta.dir, '..', 'dist');
const session = createHmac('sha256', KEY).update('session').digest('hex');
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const codes = new Map<string, number>(); // one-time links that open the app
const sockets = new Set<ServerWebSocket<unknown>>();
const SAFE = {
  'content-security-policy': `default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'self' ws://${HOST}; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
  'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'cross-origin-opener-policy': 'same-origin', 'cross-origin-resource-policy': 'same-origin', 'cache-control': 'no-store',
};
const json = (o: any, status = 200) => Response.json(o, { status, headers: SAFE });
const no = (status: number, text: string) => new Response(text, { status, headers: { ...SAFE, 'content-type': 'text/plain; charset=utf-8' } });

engine.onEvent(e => { const s = JSON.stringify(e); for (const w of sockets) w.send(s); });
engine.recover();

/* Folders and past sessions are read by a helper process, at start, on request and every half hour. */
let refreshing = false, stale = '';
const tell = (e: any) => { const s = JSON.stringify(e); for (const w of sockets) w.send(s); };
const library = () => ({ type: 'library', projects: projects(), past: history.past(), refreshing, stale, backup: history.lastBackup() });
async function refresh() {
  if (refreshing) return; refreshing = true; tell({ type: 'refreshing', refreshing });
  const p = Bun.spawn([process.execPath, join(import.meta.dir, 'refresh.ts')], { stdout: 'pipe', stderr: 'inherit', windowsHide: true }), t = setTimeout(() => p.kill(), 300_000);
  const out = await new Response(p.stdout).text(); await p.exited; clearTimeout(t); refreshing = false;
  try { stale = JSON.parse(out.trim().split('\n').pop()!).wsl ? '' : 'WSL isn’t answering, so its projects show what was last known.'; } catch { stale = 'The last refresh didn’t finish. Try again.'; }
  tell(library());
}
if (process.env.SITEPLAN_REFRESH !== '0') { refresh(); setInterval(refresh, 30 * 60_000); }

const snapshot = () => ({ chats: engine.chats(), asks: engine.asks(), projects: projects(), usage: engine.usage(), past: history.past(), tasks: tasks(), refreshing, backup: history.lastBackup(), models: engine.MODELS, asking: engine.asking(), claude: getMeta('claude') || '' });

Bun.serve({
  hostname: '127.0.0.1', port: PORT, idleTimeout: 60, maxRequestBodySize: 36_000_000,
  async fetch(req, srv) {
    const url = new URL(req.url), path = url.pathname, h = req.headers;
    // Only this app's own address, so another site can't point a name of its own at this port.
    if (h.get('host') !== HOST) return no(421, 'Wrong address');
    if (path === '/launch' && req.method === 'POST') {
      if (!same(h.get('x-siteplan-key') || '', KEY)) return no(403, 'Not allowed');
      const c = randomBytes(24).toString('hex'); codes.set(c, Date.now() + 60_000); return json({ url: `${ORIGIN}/open?code=${c}` });
    }
    if (path === '/open') {
      const c = url.searchParams.get('code') || '', ok = (codes.get(c) || 0) > Date.now(); codes.delete(c);
      if (!ok) return no(403, 'This link has already been used. Open Siteplan again.');
      return new Response(null, { status: 303, headers: { ...SAFE, location: '/', 'set-cookie': `siteplan=${session}; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000` } });
    }
    const cookie = (h.get('cookie') || '').match(/(?:^|;\s*)siteplan=([0-9a-f]+)/)?.[1] || '';
    if (!same(cookie, session)) return no(403, 'Open Siteplan from its shortcut on this PC.');
    const site = h.get('sec-fetch-site'); if (site && site !== 'same-origin' && site !== 'none') return no(403, 'Not allowed');
    if (path === '/ws') { if (h.get('origin') !== ORIGIN) return no(403, 'Not allowed'); return srv.upgrade(req) ? undefined : no(400, 'Expected a live connection'); }
    if (path.startsWith('/api/image/') && req.method === 'GET') { const [, , , chat, name] = path.split('/'), i = imageFile(chat, name || ''); return i ? new Response(Bun.file(i.f), { headers: { ...SAFE, 'content-type': i.type } }) : no(404, 'Not found'); }
    if (path.startsWith('/api/')) {
      if (req.method !== 'GET' && (h.get('origin') !== ORIGIN || !h.get('content-type')?.startsWith('application/json'))) return no(403, 'Not allowed');
      try { return json(await api(req.method, path.slice(5), req.method === 'GET' ? {} : await req.json(), url)); }
      catch (e: any) { if (e instanceof engine.Refused) return json({ error: e.message, code: e.code }, 409); console.error(e); return json({ error: 'Something went wrong. Try again.' }, 500); }
    }
    if (req.method !== 'GET') return no(405, 'Not allowed');
    let f = normalize(join(DIST, decodeURIComponent(path))); if (path !== '/' && !f.startsWith(DIST + sep)) return no(404, 'Not found');
    if (path === '/' || !existsSync(f)) { if (path !== '/') return no(404, 'Not found'); f = join(DIST, 'index.html'); }
    return new Response(Bun.file(f), { headers: SAFE });
  },
  websocket: { open(w) { sockets.add(w); w.send(JSON.stringify({ type: 'hello', ...snapshot() })); }, close(w) { sockets.delete(w); }, message() {} },
});

const text = (v: any, max = 200_000) => { if (typeof v !== 'string' || v.length > max) throw new engine.Refused('bad', 'That message is too long.'); return v; };
const images = (v: any) => { const r = readImages(v); if (typeof r === 'string') throw new engine.Refused('bad', r); return r; };
function place(b: any) {
  if (b.project === 'everyday') return { project: 'everyday', folder: EVERYDAY };
  const folder = folderOf(String(b.project), Number(b.folder) || 0); if (!folder) throw new engine.Refused('folder', 'That project’s folder can’t be found.');
  return { project: String(b.project), folder };
}
/** Linux folders are only opened once Linux is known to be running. */
async function ready(folder: string) { const w = wslOf(folder); if (w && !(await awake(w.distro))) throw new engine.Refused('folder', 'WSL isn’t answering, so this project can’t be opened right now. Try again in a minute.'); }
async function api(method: string, path: string, b: any, url: URL): Promise<any> {
  const [a, id, act] = path.split('/');
  if (method === 'GET') {
    if (a === 'chat' && id) return { entries: engine.entries(id), partial: engine.partial(id) };
    if (a === 'trust') { const p = place(Object.fromEntries(url.searchParams)); await ready(p.folder); try { return { ...trustState(p.folder), path: p.folder }; } catch (e: any) { throw new engine.Refused('folder', e.message); } }
    if (a === 'state') return snapshot();
    if (a === 'commands') { const p = place(Object.fromEntries(url.searchParams)); await ready(p.folder); return { commands: await engine.commands(p.folder) }; }
    if (a === 'brief' && id) return brief(id);
    if (a === 'record' && id) { const r = record(id); if (!r) throw new engine.Refused('bad', 'That record isn’t there any more.'); return { ...r, projects: JSON.parse(r.projects) }; }
    if (a === 'past' && id) return { said: history.transcript(id) };
    if (a === 'search') return { hits: history.search(url.searchParams.get('q') || '') };
  }
  if (method === 'POST') {
    if (a === 'trust') { const p = place(b); await ready(p.folder); if (!trust(p.folder, String(b.print))) throw new engine.Refused('trust', 'The folder changed while you were reading. Look again before you trust it.'); return { ok: true }; }
    if (a === 'chat' && !id) { const p = place(b); if (b.forkOf && !history.known(String(b.forkOf))) throw new engine.Refused('bad', 'That past session can’t be found.'); await ready(p.folder); return { id: engine.create({ ...p, text: text(b.text), model: b.model, effort: b.effort, plan: b.plan === true, forkOf: b.forkOf, images: images(b.images) }) }; }
    if (a === 'chat' && act === 'say') { const c = engine.chats().find(c => c.id === id); if (c) await ready(c.folder); engine.say(id, text(b.text), images(b.images)); return { ok: true }; }
    if (a === 'asking') { engine.setAsking(String(b.asking)); return { ok: true }; }
    if (a === 'chat' && act === 'stop') { engine.stop(id); return { ok: true }; }
    if (a === 'chat' && act === 'close') { engine.close(id); return { ok: true }; }
    if (a === 'chat' && act === 'model') { engine.setModel(id, String(b.model)); return { ok: true }; }
    if (a === 'chat' && act === 'effort') { engine.setEffort(id, String(b.effort)); return { ok: true }; }
    if (a === 'chat' && act === 'plan') { engine.setPlan(id, b.plan === true); return { ok: true }; }
    if (a === 'project' && !id) {
      const p = await createProject(b); if (typeof p === 'string') throw new engine.Refused('bad', p);
      // Siteplan made this folder and it is empty, so there is nothing to review unless a folder above it adds something.
      try { const s = scan(p.paths[0]!); if (!s.files) trust(p.paths[0]!, s.print); } catch { /* the first chat asks instead */ }
      tell(library()); return { id: p.id };
    }
    if (a === 'task') { const bad = !id ? addTask(b) : act === 'remove' ? (dropTask(id), '') : editTask(id, b); if (bad) throw new engine.Refused('bad', bad); tell({ type: 'tasks', tasks: tasks() }); return { ok: true }; }
    if (a === 'refresh') { refresh(); return { ok: true }; }
    if (a === 'past' && act === 'file') { if (!history.refile(id, (Array.isArray(b.projects) ? b.projects : []).map(String))) throw new engine.Refused('bad', 'Choose a project for that session.'); tell(library()); return { ok: true }; }
    if (a === 'past' && act === 'forget') { history.forget(id); engine.erase(id); tell(library()); return { ok: true }; }
    if (a === 'project' && act === 'adopt') { if (!adopt(id, b.into ? String(b.into) : null)) throw new engine.Refused('bad', 'That folder is no longer in the list.'); tell(library()); return { ok: true }; }
    if (a === 'ask' && id) { if (!['yes', 'chat', 'no'].includes(b.decision)) throw new engine.Refused('bad', 'Choose an answer.'); engine.answer(id, b); return { ok: true }; }
  }
  throw new engine.Refused('bad', 'Siteplan doesn’t know that action.');
}

writeFileSync(join(DATA, 'server.json'), JSON.stringify({ pid: process.pid, port: PORT }));
for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => { engine.shutdown(); process.exit(0); });
console.log(`Siteplan is running at ${ORIGIN}`);

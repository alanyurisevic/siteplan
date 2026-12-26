import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { spawn, type ChildProcess } from 'child_process';

/** A private copy of the app: its own data folder and port, and no LifeOS hooks. */
export class Rig {
  data = mkdtempSync(join(tmpdir(), 'siteplan-test-')); host: string; origin: string; cookie = ''; proc!: ChildProcess;
  env: Record<string, string> = {};
  constructor(public port: number, projects: { id: string; path: string }[] = []) {
    this.host = `siteplan.localhost:${port}`; this.origin = `http://${this.host}`;
    writeFileSync(join(this.data, 'projects.json'), JSON.stringify(projects.map(p => ({ id: p.id, name: p.id, group: '', host: '', last: '', change: '', folders: [p.id], paths: [p.path] }))));
  }
  folder(name: string) { const d = join(this.data, 'work', name); mkdirSync(d, { recursive: true }); return d; }
  raw(path: string, o: any = {}) { return fetch(`http://127.0.0.1:${this.port}${path}`, { redirect: 'manual', ...o, headers: { host: this.host, ...(o.headers || {}) } }); }
  async start() {
    this.proc = spawn('bun', [join(import.meta.dir, '..', 'server', 'index.ts')], { env: { ...process.env, SITEPLAN_DATA: this.data, SITEPLAN_PORT: String(this.port), SITEPLAN_ISOLATED: '1', SITEPLAN_REFRESH: '0', ...this.env } as any, windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'] });
    await new Promise<void>(r => this.proc.stdout!.on('data', d => String(d).includes('running') && r()));
    const l = await (await this.raw('/launch', { method: 'POST', headers: { 'x-siteplan-key': readFileSync(join(this.data, 'key'), 'utf8') } })).json() as any;
    const r = await this.raw(new URL(l.url).pathname + new URL(l.url).search); this.cookie = r.headers.get('set-cookie')!.split(';')[0];
  }
  async api(path: string, body?: any): Promise<any> {
    const r = await this.raw('/api/' + path, { headers: { cookie: this.cookie, ...(body ? { origin: this.origin, 'content-type': 'application/json' } : {}) }, ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}) }); return { status: r.status, ...(await r.json() as any) };
  }
  async trust(project: string) { const t = await this.api(`trust?project=${project}`); return this.api('trust', { project, print: t.scan.print }); }
  async chat(project: string, text: string, more = {}) { const r = await this.api('chat', { project, text, model: 'haiku', ...more }); if (!r.id) throw new Error(JSON.stringify(r)); return r.id as string; }
  async state(id: string) { return (await this.api('state')).chats.find((c: any) => c.id === id); }
  async asks(id: string) { return (await this.api('state')).asks.filter((a: any) => a.chat === id); }
  async until(id: string, want: string[], ms = 75_000) { const t = Date.now(); for (;;) { const c = await this.state(id); if (want.includes(c?.state)) return c; if (Date.now() - t > ms) throw new Error(`still ${c?.state}, wanted ${want}: ${JSON.stringify((await this.log(id)).slice(-3))}`); await Bun.sleep(250); } }
  /** Allow everything until the reply is finished. */
  async finish(id: string) { const views: any[] = []; for (;;) { const c = await this.until(id, ['wait', 'idle', 'error', 'stopped']); if (c.state !== 'wait') return { ...c, views }; for (const a of await this.asks(id)) { views.push(a.view); await this.api('ask/' + a.id, { decision: 'yes' }); } } }
  async log(id: string) { return (await this.api('chat/' + id)).entries as any[]; }
  async said(id: string) { return (await this.log(id)).filter(e => e.kind === 'ai').map(e => e.body.text).join('\n'); }
}

import { useSyncExternalStore } from 'react';

export type State = 'queued' | 'work' | 'wait' | 'idle' | 'stopped' | 'error' | 'cut';
export type Chat = { id: string; project: string; folder: string; title: string; model: string; effort: string; plan: number; state: State; created: number; updated: number; closed: number };
export type Entry = { seq: number; kind: 'me' | 'ai' | 'do' | 'note' | 'error'; ref: string | null; body: any; at: number };
export type Question = { question: string; header: string; multi: boolean; options: { label: string; description: string }[] };
export type View = { kind: 'run' | 'edit' | 'tool' | 'plan' | 'pick'; title: string; code: string; why: string; wsl?: boolean; remember?: string; questions: Question[] };
export type Ask = { id: string; chat: string; at: number; view: View };
export type Project = { id: string; name: string; group: string; host: string; last: string; change: string; folders: string[]; paths: (string | null)[]; branch?: string; fresh?: boolean };
export type Past = { id: string; title: string; first: string; started: string; ended: string; prompts: number; projects: string[]; why: string; byOwner: number };
export type Task = { id: string; title: string; area: string; who: string; project: string; due: string; min: number; done: string | null };
type Win = { utilization: number; resetsAt: number };
export type Data = { ready: boolean; online: boolean; chats: Chat[]; asks: Ask[]; projects: Project[]; past: Past[]; tasks: Task[]; refreshing: boolean; stale: string; backup: string; asking: 'each' | 'risky'; usage: { five?: Win; week?: Win; at: number } | null; models: Record<string, string>; logs: Record<string, Entry[]>; partial: Record<string, string>; toast: string };

let data: Data = { ready: false, online: false, chats: [], asks: [], projects: [], past: [], tasks: [], refreshing: false, stale: '', backup: '', asking: 'each', usage: null, models: {}, logs: {}, partial: {}, toast: '' };
const subs = new Set<() => void>();
const set = (p: Partial<Data>) => { data = { ...data, ...p }; subs.forEach(f => f()); };
export const useData = () => useSyncExternalStore(f => { subs.add(f); return () => subs.delete(f); }, () => data);
export const get = () => data;

let clear: any;
export const toast = (t: string) => { set({ toast: t }); clearTimeout(clear); clear = setTimeout(() => set({ toast: '' }), 3600); };

export class Problem extends Error { constructor(m: string, public code: string) { super(m); } }
export async function api(path: string, body?: any) {
  let r: Response;
  try { r = await fetch('/api/' + path, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); }
  catch { throw new Problem('Siteplan isn’t running. Open it again from its shortcut.', 'offline'); }
  const j = await r.json().catch(() => ({ error: 'Open Siteplan again from its shortcut.' }));
  if (!r.ok) throw new Problem(j.error, j.code); return j;
}
/** Runs an action and shows what went wrong, if anything did. */
export const attempt = async (f: () => Promise<any>) => { try { await f(); return true; } catch (e: any) { toast(e.message); return false; } };

const loading = new Set<string>();
export async function load(id: string) {
  if (data.logs[id] || loading.has(id)) return; loading.add(id);
  try { const r = await api('chat/' + id); set({ logs: { ...data.logs, [id]: r.entries }, partial: { ...data.partial, [id]: r.partial } }); } catch (e: any) { toast(e.message); } finally { loading.delete(id); }
}

function on(e: any) {
  if (e.type === 'hello') { set({ ready: true, online: true, chats: e.chats, asks: e.asks, projects: e.projects, past: e.past, tasks: e.tasks, refreshing: e.refreshing, backup: e.backup, usage: e.usage, asking: e.asking, models: e.models, logs: {}, partial: {} }); return; }
  if (e.type === 'chat') { const rest = data.chats.filter(c => c.id !== e.chat.id); set({ chats: e.chat.closed ? rest : [...rest, e.chat].sort((a, b) => a.created - b.created) }); }
  if (e.type === 'asks') set({ asks: e.asks });
  if (e.type === 'library') set({ projects: e.projects, past: e.past, refreshing: e.refreshing, stale: e.stale, backup: e.backup });
  if (e.type === 'tasks') set({ tasks: e.tasks });
  if (e.type === 'refreshing') set({ refreshing: e.refreshing });
  if (e.type === 'asking') set({ asking: e.asking });
  if (e.type === 'usage') set({ usage: e.usage });
  if (e.type === 'delta' && data.logs[e.chat]) set({ partial: { ...data.partial, [e.chat]: (data.partial[e.chat] || '') + e.text } });
  if (e.type === 'entry') {
    const l = data.logs[e.chat]; if (!l) return;
    const i = l.findIndex(x => x.seq === e.entry.seq), n = i < 0 ? [...l, e.entry] : l.map((x, k) => (k === i ? e.entry : x));
    set({ logs: { ...data.logs, [e.chat]: n }, ...(e.entry.kind === 'ai' ? { partial: { ...data.partial, [e.chat]: '' } } : {}) });
  }
}
export function connect() {
  const w = new WebSocket(`ws://${location.host}/ws`);
  w.onmessage = m => on(JSON.parse(m.data));
  w.onclose = () => { set({ online: false }); setTimeout(connect, 1500); };
}

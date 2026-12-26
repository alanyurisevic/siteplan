import { useEffect, useState } from 'react';
import { api, get, Problem, toast, type Chat, type Project, type State } from './store.ts';

/* ---- small things ---- */
export const SAY: Record<State, string> = { queued: 'Waiting for its turn', work: 'Working', wait: 'Waiting on you', idle: 'Finished', stopped: 'Stopped', error: 'Needs a look', cut: 'Interrupted' };
export const dot = (s: State) => (s === 'wait' || s === 'error' ? 'dot wait' : s === 'work' ? 'dot work' : 'dot');
export const EVERYDAY: Project = { id: 'everyday', name: 'Everyday', group: '', host: '', last: '', change: '', folders: ['Everyday'], paths: ['everyday'] };
export const find = (id: string) => (id === 'everyday' ? EVERYDAY : get().projects.find(p => p.id === id)) || { ...EVERYDAY, id, name: id };
export const days = (d: string) => (d ? Math.max(0, Math.round((new Date().setHours(12, 0, 0, 0) - new Date(d + 'T12:00:00').getTime()) / 864e5)) : 9999);
export const ago = (d: string) => { const n = days(d); return n === 9999 ? 'No history' : n === 0 ? 'Today' : n === 1 ? 'Yesterday' : n < 14 ? `${n} days ago` : n < 60 ? `${Math.round(n / 7)} weeks ago` : n < 365 ? `${Math.round(n / 30)} months ago` : n < 548 ? '1 year ago' : `${Math.round(n / 365)} years ago`; };
/** How long ago, in five steps: this week, this month, three months, this year, older. */
export const AGE = (d: string) => { const n = days(d); return n <= 7 ? 0 : n <= 31 ? 1 : n <= 92 ? 2 : n <= 365 ? 3 : 4; };
export const FILL = (d: string) => `var(--l${AGE(d)})`;
export const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
export const go = (h: string) => { location.hash = h; };
export const useHash = () => { const [h, set] = useState(location.hash); useEffect(() => { const f = () => set(location.hash); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []); return h || '#today'; };

export const Icon = ({ d, size = 20 }: { d: string; size?: number }) => <svg className="ic" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
export const IC = {
  today: 'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.600l1.500 1.500M16.900 16.900l1.500 1.500M18.400 5.600l-1.500 1.500M7.100 16.900l-1.500 1.500',
  tasks: 'M7 4h10a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3M8.500 12.200l2.400 2.400 4.800-5', duet: 'M14.500 12a5.500 5.500 0 1 1-11 0 5.500 5.500 0 0 1 11 0M20.500 12a5.500 5.500 0 1 1-11 0 5.500 5.500 0 0 1 11 0',
  map: 'M4 6l5-2 6 2 5-2v14l-5 2-6-2-5 2zM9 4v14M15 6v14', find: 'M17 11a6 6 0 1 1-12 0 6 6 0 0 1 12 0M15.500 15.500L20 20',
  plus: 'M12 5v14M5 12h14',
  target: 'M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0M15.500 12a3.500 3.500 0 1 1-7 0 3.500 3.500 0 0 1 7 0M12 12l7-7',
  wait: 'M6 16V11a6 6 0 0 1 12 0v5l1.500 2h-15zM10 20.500h4', list: 'M9 6h11M9 12h11M9 18h11M4.500 6h.01M4.500 12h.01M4.500 18h.01',
  past: 'M4 12a8 8 0 1 0 2.600-5.900M4 4.500V9h4.500M12 8v4.300l3 1.800',
  chats: 'M4 5h12v9H9l-3.500 3v-3H4zM19 9h1v9h-1.500v2.500L15.500 18H12', user: 'M15.700 8.500a3.700 3.700 0 1 1-7.400 0 3.700 3.700 0 0 1 7.400 0M5 20c.6-4 3.500-6 7-6s6.400 2 7 6',
};
/* ---- starting chats ---- */
export type Start = { project: string; folder: number; text: string; model: string; effort?: string; plan?: boolean; forkOf?: string; images?: string[]; chat?: string };
/** Starts the chat, or shows what the folder would load if it hasn't been trusted yet. */
let askTrust: (s: Start) => void = () => {};
export const onTrust = (f: typeof askTrust) => { askTrust = f; };
export const drafts: Record<string, string> = {}; // kept while the trust screen is open, so going back loses nothing
export const draftPics: Record<string, string[]> = {};
export async function begin(s: Start) {
  const k = s.chat || s.project;
  try { const r = await api(s.chat ? `chat/${s.chat}/say` : 'chat', s.chat ? { text: s.text, images: s.images } : s); delete drafts[k]; delete draftPics[k]; go('#chat/' + (s.chat || r.id)); return true; }
  catch (e: any) { if (e instanceof Problem && e.code === 'trust') { drafts[k] = s.text; draftPics[k] = s.images || []; askTrust(s); return true; } toast(e.message); return false; }
}

export const ChatRow = ({ c }: { c: Chat }) => <a className="row" href={'#chat/' + c.id}><i className={dot(c.state)} /><b>{c.title}</b><span>{find(c.project).name}. {SAY[c.state]}</span></a>;

/** A day as the owner's clock has it, never UTC. */
export const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const when = (iso: string) => ago(iso ? isoDay(new Date(iso)) : '');

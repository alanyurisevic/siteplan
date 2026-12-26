import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { api, useData } from './store.ts';
import { ago, FILL, find, go, when } from './bits.tsx';

/** The pages, in the order the sidebar shows them. Alt and the number opens each one. */
export const PAGES: [string, string][] = [['#today', 'Today'], ['#tasks', 'Tasks'], ['wait', 'Waiting on you'], ['#map', 'Map'], ['#list', 'All projects'], ['#chats', 'Chats'], ['#past', 'Past sessions'], ['#duet', 'Duet'], ['#new', 'New project']];
type Hit = { t: string; s: string; h: string; c?: string };

export function Find({ close, open }: { close: () => void; open: (h: string) => void }) {
  const d = useData(), r = useRef<HTMLDialogElement>(null), [q, setQ] = useState(''), [i, setI] = useState(0), [said, setSaid] = useState<{ session: string; bit: string }[]>([]), k = q.toLowerCase().trim();
  useEffect(() => { r.current!.showModal(); }, []);
  useEffect(() => { setI(0); setSaid([]); if (k.length < 3) return; let on = true; const t = setTimeout(() => api('search?q=' + encodeURIComponent(k)).then(x => { if (on) setSaid(x.hits); }, () => {}), 220); return () => { on = false; clearTimeout(t); }; }, [k]);
  const has = (s: string) => k.split(/\s+/).every(w => s.toLowerCase().includes(w)), take = (l: Hit[], n: number) => l.slice(0, n);
  const projects = [...d.projects].sort((a, b) => (a.last < b.last ? 1 : -1)).filter(p => has(p.name + ' ' + p.folders.join(' '))).map(p => ({ t: p.name, s: ago(p.last), h: '#p/' + p.id, c: FILL(p.last) }));
  const chats = d.chats.filter(c => has(c.title + ' ' + find(c.project).name)).map(c => ({ t: c.title, s: 'Open chat', h: '#chat/' + c.id })), titled = d.past.filter(s => has(s.title)), more = said.map(x => d.past.find(p => p.id === x.session)).filter(s => s && !titled.includes(s)) as typeof d.past;
  const past = [...titled, ...more].map(s => ({ t: s.title, s: 'Session, ' + when(s.ended).toLowerCase(), h: '#past/' + s.id }));
  const hits: Hit[] = k ? [...take(projects, 6), ...take(chats, 3), ...take(d.tasks.filter(t => !t.done && has(t.title)).map(t => ({ t: t.title, s: 'Task', h: '#tasks' })), 3), ...take(past, 6), ...take(PAGES.filter(p => has(p[1])).map(([h, t]) => ({ t, s: 'Page', h })), 3)] : [...take(chats, 3), ...take(projects, 6)];
  const pick = (h?: Hit) => { if (!h) return; r.current!.close(); open(h.h); };
  const key = (e: KeyboardEvent) => { const n = hits.length; if (n && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); const j = (i + (e.key === 'ArrowDown' ? 1 : -1) + n) % n; setI(j); document.getElementById('hit' + j)?.scrollIntoView({ block: 'nearest' }); } if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); pick(hits[i]); } };
  return <dialog ref={r} className="palette" aria-label="Find anything" onClose={close} onClick={e => { if (e.target === r.current) r.current!.close(); }}><input autoFocus role="combobox" aria-expanded="true" aria-controls="hits" aria-activedescendant={hits.length ? 'hit' + i : undefined} aria-label="Find a project, chat, task or session" placeholder="Find a project, chat, task or session" value={q} onChange={e => setQ(e.target.value)} onKeyDown={key} />
    <ul id="hits" role="listbox" aria-label="Results">{hits.map((h, j) => <li key={h.h + j} id={'hit' + j} role="option" aria-selected={j === i} onPointerMove={() => { if (i !== j) setI(j); }} onClick={() => pick(h)}><i className="dot" style={h.c ? { background: h.c } : undefined} /><b>{h.t}</b><span>{h.s}</span></li>)}</ul>{!hits.length && <p className="empty">Nothing matches. Try a shorter word.</p>}</dialog>;
}
export const Keys = () => <><p className="empty">These work anywhere in Siteplan.</p><dl className="keys">{[['Ctrl K', 'Find anything'], ['Ctrl /', 'Show this list'], ...PAGES.map(([, t], i) => [`Alt ${i + 1}`, t]), ['Enter', 'Send a message'], ['Shift Enter', 'Start a new line'], ['Esc', 'Close a panel']].map(([k, t]) => <div key={k}><dt>{k.split(' ').map(x => <kbd key={x}>{x}</kbd>)}</dt><dd>{t}</dd></div>)}</dl></>;
/** Opens a page or a panel from one address. */
export const openPage = (h: string, panel: (s: 'wait') => void) => (h === 'wait' ? panel('wait') : go(h));

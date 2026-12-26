import { useEffect, useState, type FormEvent, type KeyboardEvent } from 'react';
import { api, attempt, toast } from './store.ts';
import { go } from './bits.tsx';

/* ---- how a chat runs ---- */
export type Choices = { model: string; effort: string; plan: boolean };
export type Choose = (c: Partial<Choices>) => void;
export const useChoices = (): [Choices, Choose] => { const [c, set] = useState<Choices>({ model: 'opus', effort: '', plan: false }); return [c, x => set({ ...c, ...x })]; };
export const EFFORT = [['', 'Usual effort'], ['low', 'Low effort'], ['medium', 'Medium effort'], ['high', 'High effort'], ['xhigh', 'Extra high effort'], ['max', 'Maximum effort']];

/* ---- skills and commands ---- */
type Command = { name: string; about: string; hint: string };
const cache = new Map<string, Command[]>();
/** The list that opens when a message starts with /. `key` returns true when it used the key press. */
export function useSlash(t: string, setT: (s: string) => void, place: { project: string; folder: number }) {
  const at = `project=${encodeURIComponent(place.project)}&folder=${place.folder}`, [list, setList] = useState<Command[] | null>(cache.get(at) ?? null), [i, setI] = useState(0), [shut, setShut] = useState(false);
  const typed = /^\/\S*$/.test(t), open = typed && !shut, q = t.slice(1).toLowerCase();
  useEffect(() => { if (!typed) return setShut(false); let on = true; setList(cache.get(at) ?? null); api('commands?' + at).then(r => { cache.set(at, r.commands); if (on) setList(r.commands); }, e => { if (on) { setList([]); toast(e.message); } }); return () => { on = false; }; }, [typed, at]);
  useEffect(() => setI(0), [q]);
  const rank = (c: Command) => { const n = c.name.toLowerCase(); return n.startsWith(q) ? 0 : n.includes(q) ? 1 : c.about.toLowerCase().includes(q) ? 2 : 3; };
  const hits = open && list ? list.map(c => [rank(c), c] as const).filter(x => x[0] < 3).sort((a, b) => a[0] - b[0] || a[1].name.localeCompare(b[1].name)).map(x => x[1]) : [];
  const pick = (c: Command) => setT(`/${c.name} `);
  const key = (e: KeyboardEvent) => {
    if (!open || e.nativeEvent.isComposing) return false;
    if (e.key === 'Escape') { e.preventDefault(); setShut(true); return true; }
    if (!hits.length) return false;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const j = (i + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % hits.length; setI(j); document.getElementById('cmd' + j)?.scrollIntoView({ block: 'nearest' }); return true; }
    // A name typed in full is sent as it is.
    if ((e.key === 'Enter' && !e.shiftKey && hits[i].name.toLowerCase() !== q) || (e.key === 'Tab' && !e.shiftKey)) { e.preventDefault(); pick(hits[i]); return true; }
    return false;
  };
  const menu = open && <div className="slash">{hits.length ? <ul id="cmds" role="listbox" aria-label="Skills and commands">{hits.map((c, j) => <li key={c.name} id={'cmd' + j} role="option" aria-selected={j === i} onPointerMove={() => { if (i !== j) setI(j); }} onMouseDown={e => { e.preventDefault(); pick(c); }}><b>/{c.name}</b><span>{c.about}</span></li>)}</ul> : <p className="empty" role="status">{list ? 'No skill or command matches.' : 'Finding your skills and commands…'}</p>}</div>;
  return { menu, key, aria: { 'aria-controls': hits.length ? 'cmds' : undefined, 'aria-activedescendant': hits.length ? 'cmd' + i : undefined } };
}

/* ---- new project ---- */
const KINDS = ['Personal and tools', 'Drupal', 'WordPress', 'Webflow and custom'];
const folderName = (s: string) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '');
export function NewProject() {
  const [name, setName] = useState(''), [group, setGroup] = useState(KINDS[0]), [where, setWhere] = useState<'windows' | 'wsl'>('windows'), [busy, setBusy] = useState(false), dir = folderName(name) || 'project-name';
  const make = async (e: FormEvent) => { e.preventDefault(); if (busy) return; setBusy(true); let id = ''; if (await attempt(async () => { id = (await api('project', { name, group, where })).id; })) go('#p/' + id); setBusy(false); };
  return <div className="page narrow"><div className="phead"><div><a className="back" href="#list">← All projects</a><h1>New project</h1></div></div>
    <form className="card edit newp" onSubmit={make}><label className="wide">Name<input className="field-in" autoFocus required maxLength={80} value={name} onChange={e => setName(e.target.value)} /></label>
      <label className="wide">Kind<select className="field-in" value={group} onChange={e => { setGroup(e.target.value); if (e.target.value === 'Drupal') setWhere('wsl'); }}>{KINDS.map(k => <option key={k}>{k}</option>)}</select></label>
      <div className="wide" role="radiogroup" aria-label="Where the folder goes">{([['windows', 'Windows', `code\\${dir}`], ['wsl', 'WSL', `~/${dir}`]] as const).map(([k, t, p]) => <button type="button" key={k} className="lookrow" role="radio" aria-checked={where === k} onClick={() => setWhere(k)}><span><b>{t}</b><span>{p}</span></span></button>)}</div>
      <div className="wide"><button className="btn main" disabled={busy}>{busy ? 'Creating…' : 'Create project'}</button></div></form>
    <p className="empty">This makes an empty folder. Next, tell Claude what to build in it.</p></div>;
}

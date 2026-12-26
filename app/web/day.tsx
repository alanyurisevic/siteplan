import { useEffect, useRef, useState, type FormEvent } from 'react';
// @ts-ignore painted scene from the approved design
import Scene from './scene.js';
import { api, attempt, toast, useData, type Data, type Task } from './store.ts';
import { useSlash } from './start.tsx';
import { AddPic, Thumbs, usePics } from './pics.tsx';
import { ago, begin, ChatRow, FILL, find, IC, Icon, isoDay, plural, SAY, when } from './bits.tsx';

type Hand = (text?: string) => void;
const DUET = 'https://claude.ai/duet';
const long = (day: string) => new Date(day + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
/** Projects worked on each day, from real sessions and each folder's last change. */
function worked(d: Data) {
  const m = new Map<string, Set<string>>(), put = (day: string, p: string) => { if (!day || p === 'everyday') return; if (!m.has(day)) m.set(day, new Set()); m.get(day)!.add(p); };
  for (const p of d.projects) put(p.last, p.id); for (const s of d.past) if (s.ended) for (const p of s.projects) put(isoDay(new Date(s.ended)), p); return m;
}
/** Today's list: what is due, what slipped, and what got done today. */
const forToday = (t: Task[], now: string) => t.filter(x => (x.done ? x.done === now : x.due <= now));

export function Today({ look, open, hand }: { look: string; open: (s: 'wait' | 'look') => void; hand: Hand }) {
  const d = useData(), art = useRef<HTMLCanvasElement>(null), petals = useRef<HTMLCanvasElement>(null), sprig = useRef<HTMLCanvasElement>(null), [t, setT] = useState(''), [p, setP] = useState('everyday'), [busy, setBusy] = useState(false), [, tick] = useState(0), ph = usePics(), slash = useSlash(t, setT, { project: p, folder: 0 });
  useEffect(() => { const f = () => { Scene.paint(art.current, Scene.now()); Scene.petals(petals.current); blossom(sprig.current!); }; f(); let w: any; const r = () => { clearTimeout(w); w = setTimeout(f, 150); }; addEventListener('resize', r); return () => { clearTimeout(w); removeEventListener('resize', r); }; }, [look]);
  useEffect(() => { const i = setInterval(() => tick(n => n + 1), 60_000); return () => clearInterval(i); }, []); // rolls over at midnight
  const now = new Date(), day = isoDay(now), h = now.getHours(), n = d.asks.length, recent = [...d.projects].filter(x => x.last).sort((a, b) => (a.last < b.last ? 1 : -1)), chats = [...d.chats].sort((a, b) => b.updated - a.updated).slice(0, 5);
  const T = forToday(d.tasks, day), left = T.filter(x => !x.done).reduce((s, x) => s + x.min, 0), duet = T.filter(x => x.who === 'Duet' && !x.done);
  const ask = async (e: FormEvent) => { e.preventDefault(); if ((!t.trim() && !ph.pics.length) || busy) return; setBusy(true); if (await begin({ project: p, folder: 0, text: t, model: 'opus', images: ph.pics })) { setT(''); ph.setPics([]); } setBusy(false); };
  const resets = (s: number) => new Date(s * 1000).toLocaleString('en-US', s * 1000 - Date.now() < 864e5 ? { hour: 'numeric', minute: '2-digit' } : { weekday: 'long', hour: 'numeric' });
  return <div className="today"><section className="hero"><canvas className="art" ref={art} aria-hidden="true" /><canvas className="petals" ref={petals} aria-hidden="true" />
    <div className="hi"><h1>{h >= 5 && h < 12 ? 'Good morning' : h >= 12 && h < 17 ? 'Good afternoon' : 'Good evening'}!</h1><p>{now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</p><Next /></div>
    <div className="corner"><button className={'waiting' + (n ? '' : ' none')} onClick={() => open('wait')}><i /><span>{n ? `${n} waiting on you` : 'Nothing waiting'}</span></button><button className="me-btn" aria-label="Colors" onClick={() => open('look')}><Icon d={IC.user} size={24} /></button></div></section>
    <div className="deck"><div className="colA">
      <form className="askbar asking" onSubmit={ask} onPaste={ph.paste} onDragOver={ph.over} onDrop={ph.drop}><Thumbs p={ph} /><input aria-label="Ask Claude anything" placeholder="Ask Claude anything, or type / for skills" value={t} onChange={e => setT(e.target.value)} onKeyDown={slash.key} {...slash.aria} /><select aria-label="Where this belongs" value={p} onChange={e => setP(e.target.value)}><option value="everyday">Everyday</option>{recent.filter(x => x.paths.some(Boolean)).slice(0, 14).map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select><AddPic p={ph} /><button className="btn main" disabled={busy}>Ask</button>{slash.menu}</form>
      <Progress T={T} day={day} />
      <section className="card"><header><h2><Icon d={IC.tasks} size={24} />My tasks</h2>{T.length > 0 && <span>{T.every(x => x.done) ? 'All done for today' : left ? `About ${left} min left` : ''}</span>}</header>{T.length ? <ul className="tasks">{T.map(x => <Row key={x.id} t={x} day={day} hand={hand} />)}</ul> : <p className="empty">Nothing planned for today.</p>}<Add day={day} /></section>
      <section className="card"><header><h2>Your chats</h2>{d.chats.length > 5 && <a className="btn bare" href="#chats">See all</a>}</header><div className="rows">{chats.length ? chats.map(c => <ChatRow key={c.id} c={c} />) : <p className="empty">No open chats. Ask something above, or open a project.</p>}</div></section></div>
      <div className="colB"><Calendar day={day} />
        <section className="card duet"><canvas className="sprig" ref={sprig} aria-hidden="true" /><h2><Icon d={IC.duet} size={24} />Duet</h2><p className="say">{duet.length ? `${plural(duet.length, 'task')} for Duet today.` : 'For errands and everyday things that don’t need your files.'}</p><div><button className="btn main" onClick={() => hand(duet.length === 1 ? duet[0].title : '')}>Hand something over</button><a className="btn soft" href={DUET} target="_blank" rel="noopener noreferrer">Open Duet</a></div></section>
        <section className="card"><h2>Recent projects</h2><div className="rows">{recent.slice(0, 5).map(x => <a key={x.id} className="row" href={'#p/' + x.id}><i className="dot" style={{ background: FILL(x.last) }} /><b>{x.name}</b><span>{ago(x.last)}. {x.change}</span></a>)}</div></section>
        <section className="card"><h2>Claude plan use</h2>{d.usage?.five ? <div className="meter">{([['This five-hour window', d.usage.five], ['This week', d.usage.week]] as const).map(([t, w]) => w && <div key={t}><span>{t}</span><b>{Math.round(w.utilization * 100)}%</b><i style={{ '--v': w.utilization * 100 + '%' } as any} /><small>{w.resetsAt * 1000 < Date.now() ? 'Has reset since your last message' : `Resets ${resets(w.resetsAt)}`}</small></div>)}</div> : <p className="empty" style={{ marginTop: 12 }}>Shows up after your first message.</p>}</section></div></div></div>;
}
/** The one thing to do next: a chat that needs the owner, or else the project they touched last and where it stopped. */
function Next() {
  const d = useData(), chats = [...d.chats].sort((a, b) => b.updated - a.updated), stuck = chats.find(c => c.state === 'wait') || chats.find(c => c.state === 'error' || c.state === 'cut');
  const seen = [...d.past].sort((a, b) => (a.ended < b.ended ? 1 : -1)).flatMap(s => s.projects).find(id => d.projects.some(p => p.id === id)), id = stuck ? '' : seen || [...d.projects].sort((a, b) => (a.last < b.last ? 1 : -1))[0]?.id || '', [left, setLeft] = useState<{ id: string; text: string; on: string } | null>(null);
  useEffect(() => { if (!id) return; let on = true; api('brief/' + id).then(b => { if (on) setLeft({ id, text: b.left?.text || '', on: b.left?.on || '' }); }, () => {}); return () => { on = false; }; }, [id, d.past]);
  if (stuck) return <section className="next"><h2>{SAY[stuck.state]}</h2><b>{find(stuck.project).name}</b><p>{d.asks.find(a => a.chat === stuck.id)?.view.title || stuck.title}</p><a className="btn main" href={'#chat/' + stuck.id}>{stuck.state === 'wait' ? 'Answer' : 'Open chat'}</a></section>;
  if (!id) return null;
  const p = find(id), chat = chats.find(c => c.project === id), here = left?.id === id ? left : null;
  return <section className="next"><h2>Where you left off, {(here?.on ? when(here.on) : ago(p.last)).toLowerCase()}</h2><b>{p.name}</b><p>{here ? here.text || p.change : ''}</p><a className="btn main" href={chat ? '#chat/' + chat.id : '#p/' + id}>{chat ? 'Back to the chat' : 'Open project'}</a></section>;
}
function Progress({ T, day }: { T: Task[]; day: string }) {
  const d = useData(), w = worked(d), C = 2 * Math.PI * 84, done = T.filter(t => t.done).length, days = [6, 5, 4, 3, 2, 1, 0].map(k => { const x = new Date(day + 'T12:00:00'); x.setDate(x.getDate() - k); return x; }), n = days.map(x => w.get(isoDay(x))?.size || 0), mx = Math.max(...n, 1), week = new Set(days.flatMap(x => [...(w.get(isoDay(x)) || [])])).size;
  return <section className="card"><h2><Icon d={IC.target} size={24} />Your progress</h2><div className="prog"><svg className="ring" viewBox="0 0 200 200" role="img" aria-label={T.length ? `${done} of ${T.length} tasks done today` : 'No tasks today'}><circle cx="100" cy="100" r="84" />{done > 0 && <circle className="v" cx="100" cy="100" r="84" strokeDasharray={`${(C * done) / T.length} ${C}`} />}<text x="100" y="104">{T.length ? `${done}/${T.length}` : '0'}</text><text className="s" x="100" y="130">tasks today</text></svg>
    <dl><div><dt>{plural(week, 'project')}</dt><dd>touched this week</dd></div><div><dt>{d.chats.filter(c => c.state === 'work').length} working</dt><dd>{d.asks.length} waiting on you</dd></div></dl>
    <figure><figcaption>Projects touched each day</figcaption><div className="bars">{days.map((x, i) => <div key={i} title={`${long(isoDay(x))}: ${n[i]}`}><b>{n[i] || ''}</b><i style={{ height: n[i] ? 10 + (62 * n[i]) / mx : 3 }} className={i === 6 ? 'on' : ''} /><small>{x.toLocaleDateString('en-US', { weekday: 'narrow' })}</small></div>)}</div></figure></div></section>;
}
function Calendar({ day }: { day: string }) {
  const d = useData(), w = worked(d), [at, setAt] = useState(() => ({ y: +day.slice(0, 4), m: +day.slice(5, 7) - 1 })), [sel, setSel] = useState(day), first = new Date(at.y, at.m, 1), lead = first.getDay(), n = new Date(at.y, at.m + 1, 0).getDate(), prev = new Date(at.y, at.m, 0).getDate();
  const move = (k: number) => { const x = new Date(at.y, at.m + k, 1); setAt({ y: x.getFullYear(), m: x.getMonth() }); }, due = (x: string) => d.tasks.filter(t => t.due === x), T = due(sel), W = [...(w.get(sel) || [])];
  return <section className="card cal"><header><h2>{first.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</h2><button aria-label="Previous month" onClick={() => move(-1)}>‹</button><button aria-label="Next month" onClick={() => move(1)}>›</button></header>
    <div className="grid">{['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((x, i) => <small key={i}>{x}</small>)}{Array.from({ length: Math.ceil((lead + n) / 7) * 7 }, (_, i) => { const k = i - lead + 1; if (k < 1 || k > n) return <span className="out" key={i}>{k < 1 ? prev + k : k - n}</span>; const x = isoDay(new Date(at.y, at.m, k)), a = w.get(x)?.size || 0, b = due(x).length; return <button key={i} aria-pressed={x === sel} className={x === day ? 'now' : ''} onClick={() => setSel(x)} aria-label={`${long(x)}${a ? `, ${plural(a, 'project')} worked on` : ''}${b ? `, ${plural(b, 'task')}` : ''}`}>{k}{a || b ? <i /> : null}</button>; })}</div>
    <div className="dayinfo"><p>{long(sel)}</p>{T.map(t => <a key={t.id} href="#tasks">{t.done ? 'Done: ' : ''}{t.title}</a>)}{W.map(p => <a key={p} href={'#p/' + p}>{find(p).name}</a>)}{!T.length && !W.length && <p>Nothing on this day.</p>}</div></section>;
}

/* ---- tasks ---- */
const AREAS = ['Work', 'Home', 'Personal'], WHO = ['You', 'Claude', 'Duet'];
function Row({ t, day, hand, edit }: { t: Task; day: string; hand: Hand; edit?: boolean }) {
  const [open, setOpen] = useState(false), late = !t.done && t.due < day, about = [t.area, t.min ? `${t.min} min` : '', t.project !== 'everyday' ? find(t.project).name : ''].filter(Boolean).join(', ');
  return <li className={t.done ? 'fin' : ''}><button className="tick" role="checkbox" aria-checked={!!t.done} aria-label={t.title} onClick={() => attempt(() => api('task/' + t.id, { done: t.done ? null : day }))} /><div><b>{t.title}</b><span>{about}{t.who !== 'You' ? `. ${t.who} can do this` : ''}{late ? `. Was due ${long(t.due)}` : ''}</span></div>
    {!t.done && t.who !== 'You' && <button className="btn soft" onClick={() => (t.who === 'Duet' ? hand(t.title) : begin({ project: t.project, folder: 0, text: t.title, model: 'opus' }))}>{t.who === 'Duet' ? 'Hand to Duet' : 'Start'}</button>}{edit && <button className="btn bare" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Close' : 'Edit'}</button>}{open && <Edit t={t} close={() => setOpen(false)} />}</li>;
}
function Edit({ t, close }: { t: Task; close: () => void }) {
  const { projects } = useData(), [f, setF] = useState({ title: t.title, due: t.due, area: t.area, who: t.who, project: t.project, min: t.min }), [sure, setSure] = useState(false), up = (k: string) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const save = async (e: FormEvent) => { e.preventDefault(); if (await attempt(() => api('task/' + t.id, f))) close(); };
  return <form className="edit" onSubmit={save}><label className="wide">Task<input className="field-in" value={f.title} onChange={up('title')} autoFocus /></label><label>Day<input className="field-in" type="date" required value={f.due} onChange={up('due')} /></label><label>Minutes<input className="field-in" type="number" min="0" max="1440" value={f.min || ''} onChange={up('min')} /></label>
    <label>Area<select className="field-in" value={f.area} onChange={up('area')}>{AREAS.map(a => <option key={a}>{a}</option>)}</select></label><label>Who does it<select className="field-in" value={f.who} onChange={up('who')}>{WHO.map(a => <option key={a}>{a}</option>)}</select></label>
    <label className="wide">Project<select className="field-in" value={f.project} onChange={up('project')}><option value="everyday">Everyday (no project)</option>{[...projects].sort((a, b) => a.name.localeCompare(b.name)).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
    <div className="wide"><button className="btn main">Save</button>{sure ? <button type="button" className="btn" onClick={() => attempt(() => api(`task/${t.id}/remove`, {}))}>Yes, delete it</button> : <button type="button" className="btn bare" onClick={() => setSure(true)}>Delete task</button>}</div></form>;
}
function Add({ day, full }: { day: string; full?: boolean }) {
  const [t, setT] = useState(''), [area, setArea] = useState('Work'), [who, setWho] = useState('You'), [due, setDue] = useState('');
  const add = async (e: FormEvent) => { e.preventDefault(); if (t.trim() && (await attempt(() => api('task', { title: t, area, who, due: due || day })))) { setT(''); setDue(''); } };
  return <form className={full ? 'askbar' : 'askbar slim'} onSubmit={add}><input aria-label="New task" placeholder="Add a task" value={t} onChange={e => setT(e.target.value)} />{full && <input type="date" aria-label="Day" value={due || day} onChange={e => setDue(e.target.value)} />}<select aria-label="Area" value={area} onChange={e => setArea(e.target.value)}>{AREAS.map(a => <option key={a}>{a}</option>)}</select>{full && <select aria-label="Who does it" value={who} onChange={e => setWho(e.target.value)}>{WHO.map(a => <option key={a}>{a}</option>)}</select>}<button className="btn main">Add</button></form>;
}
export function Tasks({ hand }: { hand: Hand }) {
  const { tasks } = useData(), [area, setArea] = useState('All'), day = isoDay(new Date()), L = tasks.filter(t => area === 'All' || t.area === area), now = forToday(L, day), later = L.filter(t => !t.done && t.due > day), old = L.filter(t => t.done && t.done !== day).sort((a, b) => (a.done! < b.done! ? 1 : -1)).slice(0, 40);
  const card = (h: string, l: Task[]) => l.length > 0 && <section className="card" key={h}><h2>{h}</h2><ul className="tasks">{l.map(t => <Row key={t.id} t={t} day={day} hand={hand} edit />)}</ul></section>;
  return <div className="page narrow"><div className="listhead"><h1>Tasks</h1><div className="seg" role="group" aria-label="Show">{['All', ...AREAS].map(a => <button key={a} aria-pressed={a === area} onClick={() => setArea(a)}>{a}</button>)}</div></div><Add day={day} full />
    {card('Today', now)}{[...new Set(later.map(t => t.due))].map(x => card(long(x), later.filter(t => t.due === x)))}{!now.length && !later.length && <p className="empty">Nothing here yet. Add a task above.</p>}{old.length > 0 && <details className="olds"><summary>Finished earlier ({old.length})</summary><ul className="tasks">{old.map(t => <Row key={t.id} t={t} day={day} hand={hand} edit />)}</ul></details>}</div>;
}

/* ---- duet ---- */
export function DuetPage({ hand }: { hand: Hand }) {
  const { tasks } = useData(), day = isoDay(new Date()), L = tasks.filter(t => t.who === 'Duet' && !t.done);
  return <div className="page narrow"><div className="listhead"><h1>Duet</h1><button className="btn main" onClick={() => hand()}>Hand something over</button><a className="btn soft" href={DUET} target="_blank" rel="noopener noreferrer">Open Duet</a></div>
    <section className="card"><h2>Tasks for Duet</h2>{L.length ? <ul className="tasks">{L.map(t => <Row key={t.id} t={t} day={day} hand={hand} edit />)}</ul> : <p className="empty">None yet. When you add a task, choose Duet as the one who does it.</p>}</section>
    <section className="card"><h2>How the two work together</h2><ul className="items"><li><span><b>Handing over a task</b><br />Siteplan copies the details and opens Duet, so you paste and send.</span></li><li><span><b>Project work</b><br />Stays here. On Windows, Duet can’t open the files on your computer.</span></li><li><span><b>Duet’s own chats and tasks</b><br />These stay in Duet. It doesn’t share them with other apps.</span></li></ul></section></div>;
}
export function HandOver({ text, done }: { text: string; done: () => void }) {
  const [t, setT] = useState(text);
  const go = async (e: FormEvent) => { e.preventDefault(); if (!t.trim()) return; try { await navigator.clipboard.writeText(t); } catch { return toast('Couldn’t copy. Select the text and copy it yourself, then open Duet.'); } open(DUET, '_blank', 'noopener,noreferrer'); done(); toast('Copied. Paste it into Duet and send it.'); };
  return <><form className="start" onSubmit={go}><textarea autoFocus aria-label="What should Duet take care of?" placeholder="What should Duet take care of?" rows={5} value={t} onChange={e => setT(e.target.value)} /><div className="foot"><button className="btn main">Copy and open Duet</button></div></form><p className="empty" style={{ marginTop: 14 }}>Duet opens in a new tab. Nothing is sent until you paste it there and send it.</p></>;
}
function blossom(s: HTMLCanvasElement) {
  const W = s.clientWidth, H = s.clientHeight, g = s.getContext('2d')!; s.width = W * 2; s.height = H * 2; g.scale(2, 2); let k = 5; const r = () => (k = (k * 16807) % 2147483647) / 2147483647;
  g.strokeStyle = Scene.wood(); g.lineCap = 'round'; g.lineWidth = 3; g.beginPath(); g.moveTo(W + 4, 8); g.quadraticCurveTo(W - 50, 20, W - 104, 14); g.stroke(); g.lineWidth = 1.8; g.beginPath(); g.moveTo(W - 34, 17); g.quadraticCurveTo(W - 48, 40, W - 40, 66); g.stroke();
  [[4, 10], [14, 20], [27, 8], [36, 24], [46, 12], [40, 42], [50, 52], [38, 68], [62, 20], [74, 10], [88, 18], [102, 13], [18, 36], [8, 30]].forEach(([x, y], i) => { const z = 10 + r() * 5; g.drawImage(Scene.flower(44, r, i % 5 === 0 ? 1 : 0), W - x - z, y - z, z * 2, z * 2); });
}

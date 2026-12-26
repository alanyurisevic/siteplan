import '@fontsource-variable/figtree/index.css';
import '@fontsource-variable/source-serif-4/opsz.css';
import '@fontsource-variable/source-serif-4/opsz-italic.css';
import '@fontsource/dm-mono/400.css';
import './style.css';
import { memo, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import Markdown from 'react-markdown';
import gfm from 'remark-gfm';
import { api, attempt, connect, load, toast, useData, type Ask, type Chat, type Entry, type Past, type Project } from './store.ts';
import { ago, begin, ChatRow, dot, drafts, FILL, draftPics, find, go, IC, Icon, onTrust, plural, SAY, useHash, when, type Start } from './bits.tsx';
import { MapPage } from './map.tsx';
import { Find, Keys, openPage, PAGES } from './find.tsx';
import { AddPic, Thumbs, usePics } from './pics.tsx';
import { EFFORT, NewProject, useChoices, useSlash, type Choices, type Choose } from './start.tsx';
import { DuetPage, HandOver, Tasks, Today } from './day.tsx';

const LOOK: Record<string, [string, string, string, string]> = {
  daylight: ['Daylight', 'White and grey, pink only in the flowers and buttons', '#f5f5f2', '#a8435a'], sage: ['Sage', 'Soft greens with white blossom', '#dbe7d3', '#3c6a4e'],
  harbor: ['Harbor', 'Pale blue and navy with white blossom', '#d3e2ef', '#2d5f8b'], honey: ['Honey', 'Cream and gold, like late afternoon', '#f6e2b5', '#87560c'],
  night: ['Night', 'Dark blue with moonlit blossom', '#131c25', '#8cc3d6'], rose: ['Rose', 'Soft pink all over', '#f8d7da', '#a8435a'],
};
const savedLook = () => { try { return localStorage.look in LOOK ? localStorage.look : 'daylight'; } catch { return 'daylight'; } };
document.documentElement.dataset.look = savedLook();

function Composer({ hint, label, set, choose, place, resting = true, onSend, auto, draft = '', pics }: { draft?: string; pics?: string[]; hint: string; label: string; set: Choices; choose: Choose; place: { project: string; folder: number }; resting?: boolean; onSend: (t: string, images: string[]) => Promise<boolean>; auto?: boolean }) {
  const { models, asking } = useData(), [t, setT] = useState(draft), [busy, setBusy] = useState(false), box = useRef<HTMLTextAreaElement>(null), ph = usePics(pics), slash = useSlash(t, setT, place);
  useLayoutEffect(() => { const e = box.current!; e.style.height = 'auto'; e.style.height = Math.min(e.scrollHeight, 260) + 'px'; }, [t]);
  const send = async (e?: FormEvent) => { e?.preventDefault(); if (busy) return; if (!t.trim() && !ph.pics.length) return box.current!.focus(); setBusy(true); if (await onSend(t, ph.pics)) { setT(''); ph.setPics([]); } setBusy(false); };
  const key = (e: KeyboardEvent) => { if (slash.key(e)) return; if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } };
  return <form className="start" onSubmit={send} onPaste={ph.paste} onDragOver={ph.over} onDrop={ph.drop}><Thumbs p={ph} />{slash.menu}<textarea {...slash.aria} ref={box} autoFocus={auto} aria-label={hint} placeholder={hint} rows={2} value={t} onChange={e => setT(e.target.value)} onKeyDown={key} />
    <div className="foot"><select aria-label="Model" value={set.model} onChange={e => choose({ model: e.target.value })}>{Object.entries(models).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select><select aria-label="Effort" title={resting ? 'How hard Claude thinks' : 'You can change this once Claude has finished'} disabled={!resting} value={set.effort} onChange={e => choose({ effort: e.target.value })}>{EFFORT.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select><button type="button" className="btn bare planfirst" aria-pressed={set.plan} title="Claude shows you a plan and changes nothing until you approve it" onClick={() => choose({ plan: !set.plan })}>Plan first</button><select aria-label="When Claude asks you, in every chat" title="When Claude asks you, in every chat" value={asking} onChange={e => { const v = e.target.value; attempt(() => api('asking', { asking: v })); }}><option value="each">Ask every time</option><option value="risky">Ask when risky</option></select><AddPic p={ph} /><button className="btn main" disabled={busy}>{label}</button></div></form>;
}

/* ---- shell ---- */
function App() {
  const d = useData(), hash = useHash(), [look, setLook] = useState(savedLook), [sheet, setSheet] = useState<'' | 'wait' | 'look' | 'hand' | 'keys'>(''), [finding, setFinding] = useState(false), [handing, setHanding] = useState(''), [trust, setTrust] = useState<Start | null>(null);
  useEffect(() => { onTrust(setTrust); }, []);
  const hand = (t = '') => { setHanding(t); setSheet('hand'); };
  const open = (h: string) => openPage(h, setSheet);
  useEffect(() => {
    const f = (e: globalThis.KeyboardEvent) => {
      const ctrl = (e.ctrlKey || e.metaKey) && !e.altKey, shut = !document.querySelector('dialog[open]');
      if (ctrl && e.key.toLowerCase() === 'k') { e.preventDefault(); if (shut) setFinding(true); }
      else if (ctrl && e.key === '/') { e.preventDefault(); if (shut) setSheet('keys'); }
      else if (e.altKey && !e.ctrlKey && !e.shiftKey && /^Digit[1-9]$/.test(e.code)) { e.preventDefault(); if (shut) open(PAGES[+e.code[5] - 1][0]); }
    };
    addEventListener('keydown', f); return () => removeEventListener('keydown', f);
  }, []);
  useEffect(() => { setTrust(null); document.querySelector('main')?.scrollTo(0, 0); }, [hash]);
  const pick = (k: string) => { document.documentElement.dataset.look = k; try { localStorage.look = k; } catch { /* private window */ } setLook(k); };
  const view = hash.startsWith('#chat') ? 'chats' : hash.startsWith('#p/') ? 'p' : hash === '#map' ? 'map' : hash === '#list' ? 'list' : hash === '#new' ? 'new' : hash.startsWith('#past') ? 'past' : hash.startsWith('#record/') ? 'record' : hash === '#tasks' ? 'tasks' : hash === '#duet' ? 'duet' : 'today', n = d.asks.length;
  useEffect(() => { document.title = (n ? `(${n}) ` : '') + 'Siteplan'; }, [n]);
  const nav = (k: string, h: string, t: string, ic: string) => <a href={h} title={`${t} (Alt+${PAGES.findIndex(p => p[0] === h) + 1})`} aria-keyshortcuts={`Alt+${PAGES.findIndex(p => p[0] === h) + 1}`} className={'n-' + k} aria-current={view === k ? 'page' : undefined}><Icon d={ic} /><span>{t}</span></a>;
  return <>
    <aside className="side"><a className="logo" href="#today" aria-label="Siteplan, today"><svg viewBox="-12 -12 24 24" width="54" height="54" style={{ fill: 'var(--petal)', stroke: 'var(--petalline)' }} strokeWidth=".7" aria-hidden="true">{[0, 72, 144, 216, 288].map(a => <path key={a} transform={`rotate(${a})`} d="M0 -1.200C-5.200 -4 -4.600 -10.600 -1 -10.800L0 -9.600 1 -10.800C4.600 -10.600 5.200 -4 0 -1.200z" />)}<circle r="1.500" style={{ fill: 'var(--petalline)', stroke: 'none' }} /></svg><b>Siteplan</b></a>
      <button className="find" title="Find anything (Ctrl+K)" aria-keyshortcuts="Control+K" onClick={() => setFinding(true)}><Icon d={IC.find} /><span>Find anything</span><kbd>Ctrl K</kbd></button>
      <nav aria-label="Main"><h2>My day</h2>{nav('today', '#today', 'Today', IC.today)}{nav('tasks', '#tasks', 'Tasks', IC.tasks)}<button title="Waiting on you (Alt+3)" aria-keyshortcuts="Alt+3" onClick={() => setSheet('wait')}><Icon d={IC.wait} /><span>Waiting on you</span>{n > 0 && <em className="cnt">{n}</em>}</button>
        <h2>Projects</h2>{nav('map', '#map', 'Map', IC.map)}{nav('list', '#list', 'All projects', IC.list)}{nav('chats', '#chats', 'Chats', IC.chats)}{nav('past', '#past', 'Past sessions', IC.past)}{nav('new', '#new', 'New project', IC.plus)}<h2>Together</h2>{nav('duet', '#duet', 'Duet', IC.duet)}</nav>
      <div className="looks"><p>Colors: {LOOK[look][0]}</p><div role="radiogroup" aria-label="Colors">{Object.entries(LOOK).map(([k, [name, , a, b]]) => <button key={k} role="radio" aria-checked={k === look} aria-label={name} title={name} onClick={() => pick(k)}><i className="chip" style={{ '--c1': a, '--c2': b } as any} /></button>)}</div><button className="keyhelp" onClick={() => setSheet('keys')}>Keyboard shortcuts</button></div></aside>
    <main id="main" tabIndex={-1}>{!d.ready ? null : trust ? <Trust s={trust} back={() => setTrust(null)} /> : view === 'chats' ? <Chats id={hash.slice(6)} /> : view === 'p' ? <ProjectPage key={hash} id={hash.slice(3)} /> : view === 'map' ? <MapPage /> : view === 'list' ? <List /> : view === 'new' ? <NewProject /> : view === 'past' ? hash.length > 6 ? <Session key={hash} id={hash.slice(6)} /> : <History /> : view === 'record' ? <RecordPage key={hash} slug={hash.slice(8)} /> : view === 'tasks' ? <Tasks hand={hand} /> : view === 'duet' ? <DuetPage hand={hand} /> : <Today look={look} open={setSheet} hand={hand} />}</main>
    {sheet && <Sheet title={sheet === 'wait' ? 'Waiting on you' : sheet === 'hand' ? 'Hand to Duet' : sheet === 'keys' ? 'Keyboard shortcuts' : 'Colors'} clear={sheet === 'look'} close={() => setSheet('')}>{sheet === 'keys' ? <Keys /> : sheet === 'hand' ? <HandOver text={handing} done={() => setSheet('')} /> : sheet === 'wait' ? n ? d.asks.map(a => { const c = d.chats.find(c => c.id === a.chat); return <div key={a.id}><a className="from" href={'#chat/' + a.chat} onClick={() => setSheet('')}>{find(c?.project || '').name}: {c?.title}</a><AskCard ask={a} /></div>; }) : <p className="empty">You’re all caught up. Requests from any chat will land here.</p>
      : <div role="radiogroup" aria-label="Colors">{Object.entries(LOOK).map(([k, [name, t, a, b]]) => <button key={k} className="lookrow" role="radio" aria-checked={k === look} onClick={() => pick(k)}><i className="chip" style={{ '--c1': a, '--c2': b } as any} /><span><b>{name}</b><span>{t}</span></span></button>)}</div>}</Sheet>}
    {finding && <Find close={() => setFinding(false)} open={open} />}
    {d.ready && !d.online && <div className="offline" role="status">Reconnecting to Siteplan…</div>}
    <div className={'toast' + (d.toast ? ' on' : '')} role="status">{d.toast}</div>
  </>;
}
function Sheet({ title, clear, close, children }: { title: string; clear?: boolean; close: () => void; children: ReactNode }) {
  const r = useRef<HTMLDialogElement>(null); useEffect(() => { r.current!.showModal(); r.current!.querySelector('textarea')?.focus(); }, []);
  return <dialog ref={r} className={'sheet' + (clear ? ' clear' : '')} aria-label={title} onClose={close} onClick={e => { if (e.target === r.current) r.current!.close(); }}><header><h2>{title}</h2><button className="btn bare" onClick={() => r.current!.close()}>Close</button></header>{children}</dialog>;
}

/* ---- projects ---- */
function List() {
  const { projects, chats, stale } = useData(), [q, setQ] = useState('');
  const rows = projects.filter(p => (p.name + p.host + p.group + p.change).toLowerCase().includes(q.toLowerCase())).sort((a, b) => (a.last < b.last ? 1 : -1));
  return <div className="page"><div className="listhead"><h1>{projects.length} projects</h1><a className="btn main" href="#new">New project</a><Refresh /><input className="field-in" type="search" placeholder="Filter by name, host or change" aria-label="Filter projects" value={q} onChange={e => setQ(e.target.value)} /></div>
    {stale && <p className="done" role="status">{stale}</p>}
    <div className="tw"><table><thead><tr>{['Project', 'Platform', 'Last worked on', 'Last change', 'Host'].map(t => <th key={t} style={{ padding: '9px 12px' }}>{t}</th>)}</tr></thead><tbody>{rows.map(p => { const s = chats.filter(c => c.project === p.id).map(c => c.state), st = s.includes('wait') ? 'wait' : s.includes('work') ? 'work' : null;
      return <tr key={p.id} onClick={() => go('#p/' + p.id)}><td><a href={'#p/' + p.id}>{st ? <i className={dot(st)} title={SAY[st]} /> : <i className="sw" style={{ background: FILL(p.last) }} />}{p.name}{p.fresh && <em className="cnt">New folder</em>}</a></td><td className="n">{p.group}</td><td className="n">{ago(p.last)}</td><td className="c">{p.change}</td><td className="n">{p.host}</td></tr>; })}{!rows.length && <tr><td colSpan={5}>No project matches “{q}”.</td></tr>}</tbody></table></div></div>;
}
function ProjectPage({ id }: { id: string }) {
  const { projects, chats, past } = useData(), p = projects.find(x => x.id === id), old = past.filter(s => s.projects.includes(id)), [set, choose] = useChoices(), [folder, setFolder] = useState(0);
  if (!p) return <div className="page"><h1>That project isn’t here</h1><p className="empty" style={{ marginTop: 10 }}><a href="#list">See all projects</a></p></div>;
  const real = p.folders.filter((_, i) => p.paths[i]), mine = chats.filter(c => c.project === id);
  return <div className="page"><div className="phead"><div><a className="back" href="#list">← All projects</a><h1>{p.name}</h1><div className="meta"><span>{p.group}</span><span>{p.host}</span>{p.branch && <span>{p.branch}</span>}</div></div></div>{p.fresh && <Fresh p={p} />}
    <div className="cols"><div><Summary id={id} last={<section className="left"><h2>Last change{p.last ? `, ${ago(p.last).toLowerCase()}` : ''}</h2><p>{p.change}</p></section>}>
      <section><h2>Start a chat</h2>{mine.some(c => c.state !== 'idle' && c.state !== 'stopped') && <p className="empty">Another chat is busy in this project. Both can change the same files.</p>}{real.length ? <Composer auto draft={drafts[id]} pics={draftPics[id]} hint="What should Claude work on?" label="Start chat" set={set} choose={choose} place={{ project: id, folder }} onSend={(text, images) => begin({ project: id, folder, text, ...set, images })} /> : <p className="empty">This project has no folder on this PC, so Claude can’t open it here yet.</p>}</section>
      {mine.length > 0 && <section><h2>Open chats</h2>{mine.map(c => <ChatRow key={c.id} c={c} />)}</section>}</Summary>
      {old.length > 0 && <section><h2>Past sessions</h2>{old.map(s => <PastRow key={s.id} s={s} />)}</section>}</div>
      <aside><section><h2>{real.length > 1 ? 'Which copy to work in' : 'Folder'}</h2>{real.length > 1 ? <div role="radiogroup" aria-label="Which copy to work in">{real.map((f, i) => <button key={f} className="lookrow" role="radio" aria-checked={i === folder} onClick={() => setFolder(i)}><code>{f}</code></button>)}</div> : <code>{p.folders[0]}</code>}</section></aside></div></div>;
}

function Refresh() { const { refreshing } = useData(); return <button className="btn" disabled={refreshing} onClick={() => attempt(() => api('refresh', {}))}>{refreshing ? 'Looking…' : 'Refresh'}</button>; }
function Fresh({ p }: { p: Project }) {
  const { projects } = useData();
  return <section className="fresh"><p>This folder is new. Keep it as its own project, or add it to one you already have.</p><button className="btn" onClick={() => attempt(() => api(`project/${p.id}/adopt`, {}))}>Keep as its own</button><select className="field-in" aria-label="Add this folder to a project" value="" onChange={e => { const into = e.target.value; attempt(() => api(`project/${p.id}/adopt`, { into })).then(ok => { if (ok) go('#p/' + into); }); }}><option value="" disabled>Add to a project</option>{projects.filter(x => !x.fresh).map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select></section>;
}

/* ---- what the records say ---- */
type Line = { text: string; from: string; name: string };
type Brief = { done: (Line & { on: string; complete: boolean }) | null; left: (Line & { on: string }) | null; open: Line[]; unticked: Line[]; decisions: Line[]; rules: string[]; records: { slug: string; title: string; updated: string; complete: number }[] };
const Lines = ({ l }: { l: Line[] }) => <ul className="items">{l.map((x, i) => <li key={i} className="src-under"><span>{x.text}</span><small><a href={x.from}>{x.name}</a></small></li>)}</ul>;
function Summary({ id, last, children }: { id: string; last: ReactNode; children: ReactNode }) {
  const { past } = useData(), [b, setB] = useState<Brief | null>(null);
  useEffect(() => { let on = true; api('brief/' + id).then(r => { if (on) setB(r); }, e => toast(e.message)); return () => { on = false; }; }, [id, past]);
  if (!b) return <>{last}{children}</>;
  return <>{b.left ? <section className="left"><h2>Where you left off, {when(b.left.on).toLowerCase()}</h2><p>{b.left.text}</p><small><a href={b.left.from}>{b.left.name}</a></small></section> : last}{children}
    {b.open.length > 0 && <section><h2>Still open</h2><Lines l={b.open} /></section>}
    {b.unticked.length > 0 && <section><h2>Not ticked off</h2><p className="empty">The work is marked complete, but these were never checked off.</p><Lines l={b.unticked} /></section>}
    {(b.done || b.decisions.length > 0 || b.rules.length > 0) && <section className="more">{b.done && <details><summary>Latest goal, {b.done.complete ? 'completed' : 'not finished'}</summary><Lines l={[b.done]} /></details>}{b.decisions.length > 0 && <details><summary>Recent decisions ({b.decisions.length})</summary><Lines l={b.decisions} /></details>}{b.rules.length > 0 && <details><summary>Your rules that mention it ({b.rules.length})</summary><ul className="items">{b.rules.map((r, i) => <li key={i}><Md text={r} /></li>)}</ul></details>}{b.records.length > 0 && <details><summary>Work records ({b.records.length})</summary><ul className="items">{b.records.map(r => <li key={r.slug}><a href={'#record/' + r.slug}>{r.title}</a><small>{when(r.updated)}</small></li>)}</ul></details>}</section>}</>;
}
function RecordPage({ slug }: { slug: string }) {
  const [r, setR] = useState<{ title: string; body: string; updated: string; projects: string[] } | null>(null);
  useEffect(() => { api('record/' + slug).then(setR, e => toast(e.message)); }, [slug]);
  return r && <div className="page narrow"><div className="phead"><div>{r.projects[0] && <a className="back" href={'#p/' + r.projects[0]}>← {find(r.projects[0]).name}</a>}<h1>{r.title}</h1><div className="meta"><span>LifeOS work record</span><span>{when(r.updated)}</span></div></div></div><div className="md"><Md text={r.body.replace(/^---[\s\S]*?\n---\n/, '').replace(/^# .*\n/m, '')} /></div></div>;
}

/* ---- past sessions ---- */
const PastRow = ({ s, bit, names }: { s: Past; bit?: string; names?: boolean }) => <a className="row" href={'#past/' + s.id}><i className="dot" /><b>{s.title}</b><span>{names && s.projects.length > 0 ? s.projects.map(p => find(p).name).join(', ') + '. ' : ''}{when(s.ended)}{bit ? `. ${bit.replace(/[*`#]+/g, '')}` : `, ${plural(s.prompts, 'message')} from you`}</span></a>;
function FileUnder({ s }: { s: Past }) {
  const { projects } = useData(), sorted = [...projects].sort((a, b) => a.name.localeCompare(b.name));
  return <select className="field-in" aria-label={`File “${s.title}” under`} value={s.projects.length === 1 ? s.projects[0] : ''} onChange={e => attempt(() => api(`past/${s.id}/file`, { projects: [e.target.value] })).then(ok => { if (ok) toast(`Filed under ${find(e.target.value).name}`); })}><option value="" disabled>{s.projects.length > 1 ? 'Several projects' : 'File under'}</option><option value="everyday">Everyday (no project)</option>{sorted.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>;
}
function History() {
  const { past, backup } = useData(), [q, setQ] = useState(''), [hits, setHits] = useState<{ session: string; bit: string }[] | null>(null), loose = past.filter(s => !s.projects.length), filed = past.filter(s => s.projects.length);
  useEffect(() => { if (!q.trim()) return setHits(null); let on = true; const t = setTimeout(() => api('search?q=' + encodeURIComponent(q)).then(r => { if (on) setHits(r.hits); }, e => toast(e.message)), 220); return () => { on = false; clearTimeout(t); }; }, [q]);
  return <div className="page"><div className="listhead"><h1>{plural(past.length, 'past session')}</h1><Refresh /><input className="field-in" type="search" placeholder="Search all sessions" aria-label="Search past sessions" value={q} onChange={e => setQ(e.target.value)} /></div>
    {hits ? <section className="hist"><h2>{plural(hits.length, 'session')} found</h2>{hits.map(h => { const s = past.find(p => p.id === h.session); return s && <PastRow key={s.id} s={s} names bit={h.bit} />; })}</section> : <>
      {loose.length > 0 && <section className="hist"><h2>Needs filing ({loose.length})</h2><p className="empty">I wasn’t sure where these belong.</p>{loose.map(s => <div className="filing" key={s.id}><PastRow s={s} /><FileUnder s={s} /></div>)}</section>}
      <section className="hist"><h2>Filed</h2>{filed.map(s => <PastRow key={s.id} s={s} names />)}</section></>}
    {backup && <p className="done">Siteplan keeps its own copy of these. Last backed up {backup}.</p>}</div>;
}
function Session({ id }: { id: string }) {
  const { past, projects } = useData(), s = past.find(x => x.id === id), [said, setSaid] = useState<{ who: string; at: string; text: string }[] | null>(null), [set, choose] = useChoices(), [sure, setSure] = useState(false), [all, setAll] = useState(false);
  useEffect(() => { api('past/' + id).then(r => setSaid(r.said), e => toast(e.message)); }, [id]);
  if (!s) return <div className="page"><h1>That session isn’t here</h1><p className="empty" style={{ marginTop: 10 }}><a href="#past">See past sessions</a></p></div>;
  const home = projects.find(p => p.id === s.projects[0] && p.paths.some(Boolean)), shown = said && (all ? said : said.slice(-30));
  return <div className="page"><div className="phead"><div><a className="back" href="#past">← Past sessions</a><h1>{s.title}</h1><div className="meta"><span>{when(s.ended)}</span>{s.projects.map(p => p === 'everyday' ? <span key={p}>Everyday</span> : <a key={p} href={'#p/' + p}>{find(p).name}</a>)}</div></div></div>
    <div className="cols"><div><section className="left"><h2>Carry on from here</h2><Composer hint="Pick up where this left off" label="Continue" draft={drafts[home?.id || 'everyday']} pics={draftPics[home?.id || 'everyday']} set={set} choose={choose} place={{ project: home?.id || 'everyday', folder: 0 }} onSend={(text, images) => begin({ project: home?.id || 'everyday', folder: 0, text, ...set, forkOf: id, images })} /></section>
      <section><h2>What was said</h2>{said && !all && said.length > 30 && <button className="btn" onClick={() => setAll(true)}>Show all {said.length} messages</button>}<div className="log old">{shown?.map((m, i) => m.who === 'me' ? <div className="me" key={i}>{m.text}</div> : <div className="md" key={i}><Md text={m.text} /></div>)}</div></section></div>
      <aside><section><h2>Filed under</h2><FileUnder s={s} /><p className="empty">{s.why}</p></section><section><h2>Siteplan’s copy</h2>{sure ? <><p className="empty">This removes it from Siteplan, with its images and any open chat it belongs to. Daily backups keep a copy for up to two weeks, and Claude’s own file stays where it is.</p><button className="btn" onClick={() => attempt(() => api(`past/${id}/forget`, {})).then(ok => { if (ok) go('#past'); })}>Delete it</button> <button className="btn bare" onClick={() => setSure(false)}>Keep it</button></> : <button className="btn" onClick={() => setSure(true)}>Delete this copy</button>}</section></aside></div></div>;
}

/* ---- trust ---- */
function Trust({ s, back }: { s: Start; back: () => void }) {
  const [t, setT] = useState<{ ok: boolean; changed: boolean; path: string; scan: { print: string; items: { what: string; detail: string; runs: boolean }[] } } | null>(null), [busy, setBusy] = useState(false), name = find(s.project).name, head = useRef<HTMLHeadingElement>(null);
  useEffect(() => { head.current?.focus(); }, [t]);
  const look = () => attempt(async () => setT(await api(`trust?project=${encodeURIComponent(s.project)}&folder=${s.folder}`))).then(ok => { if (!ok) back(); });
  useEffect(() => { look(); }, []);
  if (!t) return <div className="trust"><p>Checking the folder…</p></div>;
  const run = t.scan.items.filter(i => i.runs), rest = t.scan.items.filter(i => !i.runs);
  const ok = async () => { setBusy(true); if (!(await attempt(() => api('trust', { project: s.project, folder: s.folder, print: t.scan.print })))) await look(); else if (await begin(s)) back(); setBusy(false); };
  return <div className="trust"><h1 tabIndex={-1} ref={head} style={{ outline: 'none' }}>{t.changed ? `The ${name} folder has changed` : `Trust the ${name} folder?`}</h1><p>{t.changed ? 'What it loads is different from what you trusted before.' : s.chat ? 'You haven’t trusted it yet.' : 'This is your first chat here.'} {run.length ? `Claude would load these, and ${plural(run.length, 'item')} can run or act without asking.` : rest.length ? 'Claude would load these. They don’t run by themselves, but Claude follows what they say.' : 'It has no instructions, scripts or tools of its own.'}</p>
    {t.scan.items.length > 0 && <ul className="items">{[...run, ...rest].map((i, k) => <li key={k}><span>{i.what}</span><code>{i.detail}</code></li>)}</ul>}<p className="path"><code>{t.path}</code></p>
    <button className="btn main" disabled={busy} onClick={ok}>{s.chat ? 'Trust and send' : 'Trust and start chat'}</button> <button className="btn bare" onClick={back}>Go back</button></div>;
}

/* ---- chats ---- */
function Chats({ id }: { id: string }) {
  const d = useData(), [split, setSplit] = useState(false), cur = d.chats.find(c => c.id === id) || d.chats[d.chats.length - 1];
  if (!cur) return <div className="chats"><div className="nochat"><h1>No open chats</h1><p>Ask something from Today, or start one from a project.</p><a className="btn main" href="#today">Go to Today</a></div></div>;
  const show = split ? [cur, ...d.chats.filter(c => c.id !== cur.id)].slice(0, innerWidth > 1500 ? 3 : 2) : [cur];
  return <div className="chats"><div className="tabs"><div role="tablist" aria-label="Open chats" style={{ display: 'flex', gap: 6 }}>{d.chats.map(c => <button key={c.id} className="t" role="tab" aria-selected={c.id === cur.id} title={c.title} onClick={() => go('#chat/' + c.id)}><i className={dot(c.state)} title={SAY[c.state]} />{find(c.project).name}</button>)}</div>{d.chats.length > 1 && <button className="btn" aria-pressed={split} onClick={() => setSplit(!split)}>Side by side</button>}</div>
    <div className={'panes' + (split ? '' : ' solo')}>{show.map(c => <Pane key={c.id} c={c} />)}</div></div>;
}
function Pane({ c }: { c: Chat }) {
  const d = useData(), log = d.logs[c.id], part = d.partial[c.id] || '', mine = d.asks.filter(a => a.chat === c.id), box = useRef<HTMLDivElement>(null), stick = useRef(true), [files, setFiles] = useState(false), busy = c.state === 'work' || c.state === 'wait' || c.state === 'queued', place = { project: c.project, folder: Math.max(0, find(c.project).paths.filter(Boolean).findIndex(p => p!.toLowerCase() === c.folder.toLowerCase())) };
  useEffect(() => { load(c.id); }, [c.id, log === undefined]);
  useLayoutEffect(() => { const e = box.current; if (e && stick.current) e.scrollTop = e.scrollHeight; }, [log, part, mine.length]);
  const touched = new Map<string, { add: number; del: number }>();
  for (const e of log || []) if (e.kind === 'do' && e.body.state === 'ok' && e.body.add !== undefined && !e.body.plan) { const f = e.body.file || e.body.what, x = touched.get(f) || { add: 0, del: 0 }; touched.set(f, { add: x.add + e.body.add, del: x.del + e.body.del }); }
  const T = [...touched.values()], add = T.reduce((s, x) => s + x.add, 0), del = T.reduce((s, x) => s + x.del, 0);
  const short = (f: string) => (f.toLowerCase().startsWith(c.folder.toLowerCase()) ? f.slice(c.folder.length + 1) : f).replace(/\\/g, '/');
  return <section className="pane" aria-label={c.title}><header><i className={dot(c.state)} title={SAY[c.state]} /><div><h2 title={c.title}>{c.title}</h2><a href={c.project === 'everyday' ? '#today' : '#p/' + c.project}>{find(c.project).name}</a></div>{busy ? <button className="btn" onClick={() => attempt(() => api(`chat/${c.id}/stop`, {}))}>Stop</button> : <button className="btn bare" onClick={() => attempt(async () => { await api(`chat/${c.id}/close`, {}); go('#chats'); })}>Close chat</button>}</header>
    <div className="log" ref={box} tabIndex={0} aria-label="Conversation" onScroll={e => { const x = e.currentTarget; stick.current = x.scrollHeight - x.scrollTop - x.clientHeight < 60; }}>
      {log?.map(e => <Line key={e.seq} e={e} chat={c.id} />)}{part && <div className="md"><Md text={part} /></div>}{mine.map(a => <AskCard key={a.id} ask={a} />)}
      {c.state === 'work' && !part && <p className="done"><i className="dot work" />Working</p>}{c.state === 'queued' && <p className="done"><i className="dot" />Three chats are already working. This one starts next.</p>}</div>
    <div className="comp">{touched.size > 0 && <><div className="files"><button aria-expanded={files} onClick={() => setFiles(!files)}>{plural(touched.size, 'file')} changed</button><span><span className="add">+{add}</span> <span className="del">−{del}</span></span></div>{files && <ul className="flist">{[...touched].map(([f, x]) => <li key={f}><span>{short(f)}</span><span className="add">+{x.add}</span><span className="del">−{x.del}</span></li>)}</ul>}</>}
      <Composer hint={mine.length ? 'Reply instead of answering' : 'Reply to Claude'} label="Send" draft={drafts[c.id]} pics={draftPics[c.id]} place={place} resting={!busy} set={{ model: c.model, effort: c.effort, plan: !!c.plan }} choose={x => attempt(async () => { for (const [k, v] of Object.entries(x)) await api(`chat/${c.id}/${k}`, { [k]: v }); })} onSend={(text, images) => { stick.current = true; return begin({ ...place, text, model: c.model, images, chat: c.id }); }} /></div></section>;
}
const Md = memo(({ text }: { text: string }) => <Markdown remarkPlugins={[gfm]} disallowedElements={['img']} components={{ a: ({ href, children }) => <a href={/^https?:/i.test(href || '') ? href : undefined} target="_blank" rel="noopener noreferrer">{children}</a> }}>{text}</Markdown>);
const Line = memo(({ e, chat }: { e: Entry; chat: string }) => {
  const b = e.body;
  if (e.kind === 'me') return <div className="me">{b.images?.map((n: string) => <a key={n} href={`/api/image/${chat}/${n}`} target="_blank" rel="noopener"><img src={`/api/image/${chat}/${n}`} alt="Image you sent" /></a>)}{b.text}</div>;
  if (e.kind === 'ai') return <div className="md"><Md text={b.text} /></div>;
  if (e.kind === 'note') return <p className="done">{b.text}</p>;
  if (e.kind === 'error') return <div className="err" role="alert">{b.text}</div>;
  return <details className="do"><summary>{b.what}{b.state === 'fail' && <span className="bad">didn’t work</span>}</summary>{b.detail && <pre>{b.detail}</pre>}{b.out && !b.file && <pre>{b.out}</pre>}</details>;
});
function AskCard({ ask }: { ask: Ask }) {
  const v = ask.view, [busy, setBusy] = useState(false), [picked, setPicked] = useState<Record<string, string[]>>({}), [own, setOwn] = useState<Record<string, string>>({});
  // Cards move when one is answered, so a click in the first half second after that is ignored: it was meant for another card.
  const list = useData().asks.map(a => a.id).join(), since = useRef(0); useLayoutEffect(() => { since.current = performance.now(); }, [list]);
  const send = async (b: any) => { if (performance.now() - since.current < 500) return; setBusy(true); if (!(await attempt(() => api('ask/' + ask.id, b)))) setBusy(false); };
  if (v.kind === 'plan') return <div className="ask plan"><h3>{v.title}</h3><div className="md"><Md text={v.code} /></div><p>To change it, reply below.</p><div className="acts2"><button className="btn go" disabled={busy} onClick={() => send({ decision: 'yes' })}>Approve and start</button><button className="btn bare" disabled={busy} onClick={() => send({ decision: 'no' })}>Keep planning</button></div></div>;
  if (v.kind !== 'pick') { const lines = v.code.split('\n').length, long = lines > 14 || v.code.length > 1000; return <div className="ask"><h3>{v.title}</h3><pre tabIndex={0}>{v.code}</pre>{v.why && <p>{v.why}</p>}{v.wsl && <p className="where">Runs inside WSL.</p>}{long && <p><b>{lines > 1 ? `${lines} lines` : `${v.code.length} characters`}.</b> Scroll to read all of it before you allow it.</p>}<div className="acts2"><button className="btn go" disabled={busy} onClick={() => send({ decision: 'yes' })}>Allow once</button>{v.remember && <button className="btn" disabled={busy} style={{ whiteSpace: 'normal' }} onClick={() => send({ decision: 'chat' })}>{v.remember}</button>}<button className="btn bare" disabled={busy} onClick={() => send({ decision: 'no' })}>Don’t allow</button></div></div>; }
  const val = (q: string) => own[q]?.trim() || (picked[q] || []).join(', '), all = v.questions.every(q => val(q.question));
  return <div className="ask">{v.questions.map((q, i) => <div key={i}><h3 style={i ? { marginTop: 18 } : undefined}>{q.question}</h3>{q.options.map(o => { const on = (picked[q.question] || []).includes(o.label); return <button key={o.label} className="opt" aria-pressed={on} disabled={busy} onClick={() => { setOwn({ ...own, [q.question]: '' }); setPicked({ ...picked, [q.question]: q.multi ? (on ? picked[q.question].filter(x => x !== o.label) : [...(picked[q.question] || []), o.label]) : [o.label] }); }}><b>{o.label}</b><span>{o.description}</span></button>; })}<input className="field-in ownanswer" placeholder="Or type your own answer" aria-label={`Your own answer: ${q.question}`} value={own[q.question] || ''} onChange={e => setOwn({ ...own, [q.question]: e.target.value })} /></div>)}
    <div className="acts2"><button className="btn go" disabled={busy || !all} onClick={() => send({ decision: 'yes', answers: Object.fromEntries(v.questions.map(q => [q.question, val(q.question)])) })}>Send answer</button><button className="btn bare" disabled={busy} onClick={() => send({ decision: 'no' })}>Skip</button></div></div>;
}

connect();
createRoot(document.getElementById('root')!).render(<App />);

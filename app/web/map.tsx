import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { useData, type Chat } from './store.ts';
import { ago, AGE, dot, find, go, plural, SAY } from './bits.tsx';
import { area, chord, layout, round, type P, type Plot } from './plot.ts';

const DISTRICTS = ['Drupal', 'WordPress', 'Webflow and custom', 'Personal and tools'], AGES = ['This week', 'This month', '3 months', 'This year', 'Older'], MAX = 9;
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const wrap = (t: string, max: number) => t.split(' ').reduce<string[]>((o, w) => { const l = o[o.length - 1]; if (l && (l + ' ' + w).length <= max) o[o.length - 1] = l + ' ' + w; else o.push(w); return o; }, []);
/** The largest type at which the whole name fits inside its plot. */
function label(name: string, p: P[], c: P) {
  const xs = p.map(a => a[0]), wd = Math.max(...xs) - Math.min(...xs);
  for (let fs = Math.min(21, Math.max(11, Math.sqrt(area(p)) / 8.6)); ; fs -= 0.5) {
    const lines = wrap(name, Math.max(4, Math.floor((wd * 0.84) / (fs * 0.54)))), fits = lines.every((t, j) => { const ch = chord(p, c[1] + (j - (lines.length - 1) / 2) * fs * 1.15); return ch && 2 * Math.min(c[0] - ch[0], ch[1] - c[0]) > t.length * fs * 0.55 + 6; });
    if (fits || fs <= 4) return { fs, lines };
  }
}

export function MapPage() {
  const d = useData(), ground = useRef<HTMLDivElement>(null), world = useRef<SVGGElement>(null), tip = useRef<HTMLDivElement>(null), V = useRef({ k: 1, x: 0, y: 0 }), drag = useRef<{ x: number; y: number; vx: number; vy: number; moved: boolean } | null>(null), anim = useRef(0);
  const [size, setSize] = useState<[number, number]>([0, 0]), [kind, setKind] = useState('all'), [age, setAge] = useState<number | null>(null), [over, setOver] = useState(''), [focus, setFocus] = useState('');
  const by = useMemo(() => new Map(d.projects.map(p => [p.id, p])), [d.projects]), sessions = useMemo(() => { const m = new Map<string, number>(); for (const s of d.past) for (const p of s.projects) m.set(p, (m.get(p) || 0) + 1); return m; }, [d.past]);
  const items = d.projects.map(p => ({ id: p.id, district: Math.max(0, DISTRICTS.indexOf(p.group) < 0 ? 2 : DISTRICTS.indexOf(p.group)), weight: 1.75 + Math.sqrt(sessions.get(p.id) || 0) * 0.75 + [1.2, 0.8, 0.4, 0.1, 0][AGE(p.last)] })), sig = JSON.stringify(items);
  const [w, h] = size, map = useMemo(() => (w > 50 && h > 50 ? layout(items, DISTRICTS, w, h) : { plots: [], labels: [] }), [sig, w, h]);
  const state = (id: string) => { const s = d.chats.filter(c => c.project === id).map(c => c.state); return s.includes('wait') ? 'wait' : s.includes('work') ? 'work' : null; };

  const apply = () => { const v = V.current; world.current?.setAttribute('transform', `translate(${v.x} ${v.y}) scale(${v.k})`); world.current?.querySelectorAll<SVGTextElement>('.plot text').forEach(t => { t.style.visibility = Number(t.dataset.fs) * v.k < 10.5 ? 'hidden' : ''; }); if (ground.current) ground.current.style.touchAction = v.k > 1 ? 'none' : 'pan-y'; };
  const held = (v: { k: number; x: number; y: number }) => { const k = Math.min(MAX, Math.max(1, v.k)); return { k, x: Math.min(0, Math.max(w * (1 - k), v.x)), y: Math.min(0, Math.max(h * (1 - k), v.y)) }; };
  const about = (f: number, x: number, y: number) => { const v = V.current, k = Math.min(MAX, Math.max(1, v.k * f)), r = k / v.k; return held({ k, x: x - (x - v.x) * r, y: y - (y - v.y) * r }); };
  const fly = (to: typeof V.current, ms: number, done?: () => void) => {
    cancelAnimationFrame(anim.current); if (calm()) { V.current = to; apply(); done?.(); return; }
    const a = { ...V.current }, t0 = performance.now(), f = (t: number) => { const u = Math.max(0, Math.min(1, (t - t0) / ms)), e = 1 - (1 - u) ** 3; V.current = { k: a.k + (to.k - a.k) * e, x: a.x + (to.x - a.x) * e, y: a.y + (to.y - a.y) * e }; apply(); if (u < 1) anim.current = requestAnimationFrame(f); else done?.(); }; anim.current = requestAnimationFrame(f);
  };
  const enter = (q: Plot) => { setOver(''); const xs = q.shape.map(a => a[0]), ys = q.shape.map(a => a[1]), k = Math.min(7, 0.9 * Math.min(w / (Math.max(...xs) - Math.min(...xs)), h / (Math.max(...ys) - Math.min(...ys)))); fly({ k, x: w / 2 - q.at[0] * k, y: h / 2 - q.at[1] * k }, 420, () => go('#p/' + q.id)); };

  useLayoutEffect(() => { const g = ground.current!, o = new ResizeObserver(() => { clearTimeout(t); t = setTimeout(read, 80); }); let t: any; const read = () => setSize([g.clientWidth, g.clientHeight]); read(); o.observe(g); return () => { o.disconnect(); clearTimeout(t); cancelAnimationFrame(anim.current); }; }, []);
  useLayoutEffect(() => { V.current = { k: 1, x: 0, y: 0 }; }, [map]);
  useLayoutEffect(apply);
  useEffect(() => { const g = ground.current!, f = (e: WheelEvent) => { e.preventDefault(); cancelAnimationFrame(anim.current); const b = g.getBoundingClientRect(); V.current = about(Math.exp(-e.deltaY * 0.0016), e.clientX - b.left, e.clientY - b.top); apply(); }; g.addEventListener('wheel', f, { passive: false }); return () => g.removeEventListener('wheel', f); }, [w, h]);

  const move = (e: PointerEvent) => {
    const g = drag.current, el = (e.target as Element).closest?.('.plot') as HTMLElement | null;
    if (g) { const dx = e.clientX - g.x, dy = e.clientY - g.y; if (Math.hypot(dx, dy) > 5 && !g.moved) { g.moved = true; if (V.current.k > 1) ground.current!.setPointerCapture(e.pointerId); } if (g.moved) { V.current = held({ ...V.current, x: g.vx + dx, y: g.vy + dy }); apply(); } }
    const id = g?.moved ? '' : el?.dataset.id || ''; if (id !== over) setOver(id);
    const t = tip.current, b = ground.current!.getBoundingClientRect(); if (t) { const x = e.clientX - b.left, y = e.clientY - b.top; t.style.left = (x + 290 > b.width ? Math.max(4, x - 284) : x + 14) + 'px'; t.style.top = Math.min(y + 14, b.height - t.offsetHeight - 6) + 'px'; }
  };
  const key = (e: KeyboardEvent, i: number) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); return enter(map.plots[i]); }
    const v = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[e.key]; if (!v || e.altKey) return; e.preventDefault();
    const a = map.plots[i].at; let best = -1, s = 1e9;
    map.plots.forEach((q, j) => { const dx = q.at[0] - a[0], dy = q.at[1] - a[1], f = dx * v[0] + dy * v[1]; if (f < 8) return; const c = f + 2.2 * Math.abs(dx * v[1] - dy * v[0]); if (c < s) { s = c; best = j; } });
    if (best < 0) return; const q = map.plots[best]; setFocus(q.id); (world.current!.querySelector(`[data-id="${CSS.escape(q.id)}"]`) as SVGGElement).focus();
    const k = V.current.k; if (k > 1) fly(held({ k, x: w / 2 - q.at[0] * k, y: h / 2 - q.at[1] * k }), 200);
  };
  const first = map.plots.some(q => q.id === focus) ? focus : map.plots[0]?.id, tipped = by.get(over), busy = (s: string) => d.chats.filter(c => c.state === s), RowChat = ({ c, t }: { c: Chat; t: string }) => <a className="row" href={'#chat/' + c.id}><i className={dot(c.state)} /><b>{find(c.project).name}</b><span>{t}</span></a>;
  const recent = [...d.projects].filter(p => p.last && !state(p.id)).sort((a, b) => (a.last < b.last ? 1 : -1)).slice(0, 6), zoom = (f: number) => fly(about(f, w / 2, h / 2), 220);
  return <div className="mapview"><section className="field" aria-label="Project map"><div className="bar"><h1 className="only-sr">Project map</h1>
    <div className="seg" role="group" aria-label="Show">{[['all', `All ${d.projects.length}`], ['work', 'Client'], ['own', 'Personal']].map(([k, t]) => <button key={k} aria-pressed={kind === k} onClick={() => setKind(k)}>{t}</button>)}</div>
    <div className="key" role="group" aria-label="Last worked on">{AGES.map((t, i) => <button key={t} aria-pressed={age === i} onClick={() => setAge(age === i ? null : i)}><i style={{ background: `var(--l${i})` }} />{t}</button>)}</div>
    <div className="zoom"><button className="btn" aria-label="Zoom in" onClick={() => zoom(1.5)}>+</button><button className="btn" aria-label="Zoom out" onClick={() => zoom(0.667)}>−</button><button className="btn" onClick={() => fly({ k: 1, x: 0, y: 0 }, 260)}>Fit</button></div></div>
    <div className="ground" ref={ground} onPointerDown={e => { if (e.button === 0) { cancelAnimationFrame(anim.current); drag.current = { x: e.clientX, y: e.clientY, vx: V.current.x, vy: V.current.y, moved: false }; } }} onPointerMove={move} onPointerUp={() => setTimeout(() => { drag.current = null; })} onPointerCancel={() => { drag.current = null; }} onPointerLeave={() => { setOver(''); if (!drag.current?.moved) drag.current = null; }}>
      <svg role="group" aria-label="Projects. Use the arrow keys to move between them, and Enter to open one."><g ref={world}>{map.labels.map(l => <text key={l.name} className="dist" x={l.x} y={l.y}>{l.name}</text>)}
        {map.plots.map((q, i) => { const p = by.get(q.id); if (!p) return null; const own = p.group === DISTRICTS[3], a = AGE(p.last), st = state(q.id), { fs, lines } = label(p.name, q.shape, q.at), two = area(q.shape) > 9500, off = two ? fs * 0.55 : 0, small = Math.max(11, fs * 0.72), shape = round(q.shape, 7), t = `var(--t${a})`, dim = (kind === 'own' && !own) || (kind === 'work' && own) || (age !== null && a !== age);
          return <g key={q.id} className={`plot ${st || ''}${dim ? ' dim' : ''}`} data-id={q.id} role="link" tabIndex={q.id === first ? 0 : -1} aria-label={`${p.name}, ${ago(p.last)}${st ? ', ' + SAY[st].toLowerCase() : ''}`} onFocus={() => setFocus(q.id)} onKeyDown={e => key(e, i)} onClick={() => { if (!drag.current?.moved) enter(q); }}><path className="shape" d={shape} fill={`var(--l${a})`} /><path className="edge" d={shape} />
            {lines.map((s, j) => <text key={j} x={q.at[0]} y={q.at[1] + (j - (lines.length - 1) / 2) * fs * 1.15 + fs * 0.35 - off} data-fs={fs} fontSize={fs} fill={t}>{s}</text>)}{two && <text className="when" x={q.at[0]} y={q.at[1] + ((lines.length + 1) / 2) * fs * 1.15 + fs * 0.12} data-fs={small} fontSize={small} fill={t}>{ago(p.last)}</text>}</g>; })}</g></svg>
      <div className={'tip' + (tipped ? ' on' : '')} ref={tip} aria-hidden="true">{tipped && <><b>{tipped.name}</b><p>{state(over) ? SAY[state(over)!] + '. ' : ''}{tipped.change}</p><p>{[tipped.host, sessions.get(over) ? plural(sessions.get(over)!, 'session') : ''].filter(Boolean).join(', ')}</p></>}</div></div></section>
    <aside className="rail">{busy('wait').length > 0 && <section><h2>Waiting on you</h2>{busy('wait').map(c => <RowChat key={c.id} c={c} t={d.asks.find(a => a.chat === c.id)?.view.title || c.title} />)}</section>}{busy('work').length > 0 && <section><h2>Working now</h2>{busy('work').map(c => <RowChat key={c.id} c={c} t={c.title} />)}</section>}
      <section><h2>Recent projects</h2>{recent.map(p => <a key={p.id} className="row" href={'#p/' + p.id}><i className="dot" style={{ background: `var(--l${AGE(p.last)})` }} /><b>{p.name}</b><span>{ago(p.last)}. {p.change}</span></a>)}<a className="btn bare" href="#list">See all as a list</a></section></aside></div>;
}

/** Which project a past session belongs to, from the folders it touched and what was said. Unsure means unfiled, never a guess. */
import type { Project } from './catalog.ts';

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');
const words = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
export type Tally = { paths: Map<string, number>; said: Map<string, number> };
export const tally = (): Tally => ({ paths: new Map(), said: new Map() });

export function matcher(projects: Project[]) {
  const byFolder = new Map<string, string>(), alias = new Map<string, string | null>();
  // A name shared by two projects says nothing about either.
  const name = (a: string, id: string) => { if (a.length >= 4) alias.set(a, alias.has(a) && alias.get(a) !== id ? null : id); };
  for (const p of projects) {
    for (const f of p.folders) { const b = f.split('/').pop()!.toLowerCase(); if (!/^webflow/.test(b)) { byFolder.set(b, p.id); name(squash(b), p.id); name(squash(b.replace(/[-_]?(d?\d{1,2}|git|theme)$/, '')), p.id); } }
    name(squash(p.name), p.id); name(squash(p.id), p.id);
  }
  const esc = [...byFolder.keys()].sort((a, b) => b.length - a.length).map(b => b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const folder = new RegExp(`(?:/home/[a-z0-9_]+|~|/local sites|/code)/(${esc})(?![a-z0-9_-])|(?:^|[/\\s"'])(${esc})\\.(?:ddev\\.site|local)\\b`, 'g');
  return {
    /** What a tool was given: each project counts once per call. */
    used(t: Tally, input: string) { for (const id of new Set([...input.toLowerCase().replace(/\\+/g, '/').matchAll(folder)].map(m => byFolder.get(m[1] || m[2])!))) t.paths.set(id, (t.paths.get(id) || 0) + 1); },
    said(t: Tally, text: string, weight: number) {
      const w = words(text.slice(0, 6000)), hit = new Set<string>();
      for (let i = 0; i < w.length; i++) { let s = ''; for (let n = 0; n < 5 && i + n < w.length; n++) { s += w[i + n]; const id = alias.get(s); if (id) hit.add(id); } }
      for (const id of hit) t.said.set(id, (t.said.get(id) || 0) + weight);
    },
  };
}

export function file(t: Tally): { projects: string[]; why: string } {
  const score = new Map<string, number>(); for (const m of [t.paths, t.said]) for (const [k, v] of m) score.set(k, (score.get(k) || 0) + v);
  const s = [...score].sort((a, b) => b[1] - a[1]), total = s.reduce((n, [, v]) => n + v, 0); if (!total) return { projects: [], why: 'No project folder or name came up' };
  const why = (ids: string[]) => ids.map(id => { const p = t.paths.get(id) || 0; return p ? `worked in its folder ${p} time${p === 1 ? '' : 's'}` : 'named in the conversation'; })[0];
  if (s[0][1] >= 5 && s[0][1] / total >= 0.6) { const ids = [s[0][0], ...s.slice(1, 3).filter(([k, v]) => v / total >= 0.2 && (t.paths.get(k) || 0) >= 8).map(x => x[0])]; return { projects: ids, why: why(ids) }; }
  // Work done across a few sites belongs to each of them.
  const big = s.filter(([k, v]) => v / total >= 0.1 && (t.paths.get(k) || 0) >= 5);
  if (big.length > 1 && big.length <= 5 && big.reduce((n, [, v]) => n + v, 0) / total >= 0.8) return { projects: big.map(x => x[0]), why: `worked in ${big.length} project folders` };
  return { projects: [], why: s.length > 1 ? 'Several projects came up and none stood out' : 'Too little to go on' };
}

/** Lays projects out like plots of land: each one's area follows its share of the work. A weighted power diagram, relaxed until the areas match. */
export type P = [number, number];
const clip = (p: P[], nx: number, ny: number, c: number) => {
  const o: P[] = [];
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length], da = nx * a[0] + ny * a[1] - c, db = nx * b[0] + ny * b[1] - c;
    if (da <= 0) o.push(a);
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) { const t = da / (da - db); o.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
  }
  return o;
};
export const area = (p: P[]) => Math.abs(p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) / 2);
const centre = (p: P[]): P => { let x = 0, y = 0, s = 0; p.forEach((a, i) => { const b = p[(i + 1) % p.length], k = a[0] * b[1] - b[0] * a[1]; s += k; x += (a[0] + b[0]) * k; y += (a[1] + b[1]) * k; }); return s ? [x / (3 * s), y / (3 * s)] : p[0] || [0, 0]; };
function cell(S: P[], W: number[], i: number, B: P[], gap: number) {
  let p = B;
  for (let j = 0; j < S.length && p.length; j++) { if (j === i) continue; const dx = S[j][0] - S[i][0], dy = S[j][1] - S[i][1], d = Math.hypot(dx, dy) || 1e-6; p = clip(p, dx / d, dy / d, (S[j][0] ** 2 + S[j][1] ** 2 - S[i][0] ** 2 - S[i][1] ** 2 + W[i] - W[j]) / (2 * d) - gap / 2); }
  return p;
}
function split(B: P[], weights: number[], gap: number, seed: number) {
  let r = seed; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647, total = area(B), sum = weights.reduce((a, b) => a + b, 0), want = weights.map(w => (w / sum) * total);
  const xs = B.map(p => p[0]), ys = B.map(p => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const inside = (): P => { for (let k = 0; k < 200; k++) { const p: P = [x0 + rnd() * (x1 - x0), y0 + rnd() * (y1 - y0)]; let s = 0, ok = true; for (let i = 0; i < B.length && ok; i++) { const a = B[i], b = B[(i + 1) % B.length], c = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]); if (s && c * s < 0) ok = false; s = s || c; } if (ok) return p; } return centre(B); };
  const S = weights.map(inside), W = weights.map(() => 0);
  for (let k = 0; k < 160; k++) for (let i = 0; i < S.length; i++) { const p = cell(S, W, i, B, 0); if (p.length < 3) { S[i] = inside(); W[i] = Math.max(...W); continue; } S[i] = centre(p); W[i] += (want[i] - area(p)) * 0.22; }
  return S.map((_, i) => cell(S, W, i, B, gap));
}
export const round = (p: P[], r: number) => p.map((b, i) => {
  const a = p[(i - 1 + p.length) % p.length], c = p[(i + 1) % p.length], l = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, m = Math.hypot(c[0] - b[0], c[1] - b[1]) || 1, q = Math.min(r, l / 2.2), s = Math.min(r, m / 2.2), f = (v: number[]) => v.map(n => n.toFixed(1)).join(' ');
  return `${i ? 'L' : 'M'}${f([b[0] + ((a[0] - b[0]) / l) * q, b[1] + ((a[1] - b[1]) / l) * q])}Q${f(b)} ${f([b[0] + ((c[0] - b[0]) / m) * s, b[1] + ((c[1] - b[1]) / m) * s])}`;
}).join('') + 'Z';
export const chord = (p: P[], y: number): P | null => { const x: number[] = []; p.forEach((a, i) => { const b = p[(i + 1) % p.length]; if ((a[1] <= y && b[1] > y) || (b[1] <= y && a[1] > y)) x.push(a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1])); }); return x.length > 1 ? [Math.min(...x), Math.max(...x)] : null; };

export type Item = { id: string; district: number; weight: number };
export type Plot = { id: string; shape: P[]; at: P };
/** Four districts with flat tops, so names always have room, and slanted sides, so it still reads as land. */
export function layout(items: Item[], names: string[], w: number, h: number) {
  const groups = names.map((_, k) => items.filter(i => i.district === k)), [a, b, c, o] = groups.map(g => g.reduce((s, i) => s + i.weight, 0) + 1.2), T = a + b + c + o, G = 7;
  let D: P[][];
  if (w > h * 0.9) {
    const X = (w * a) / T, Y = (h * b) / (b + c + o), t = 18, at = (y: number) => X + t - (2 * t * y) / h, y0 = Y + G, m = at(y0) + G, n = at(h) + G, mid = m + ((w - m) * c) / (c + o);
    D = [[[0, 0], [at(0) - G, 0], [at(h) - G, h], [0, h]], [[at(0) + G, 0], [w, 0], [w, Y - G], [at(Y - G) + G, Y - G]], [[m, y0], [mid + 12 - G, y0], [mid - 12 - G, h], [n, h]], [[mid + 12 + G, y0], [w, y0], [w, h], [mid - 12 + G, h]]];
  } else {
    const y1 = (h * a) / T, y2 = y1 + (h * b) / T, x = (w * c) / (c + o);
    D = [[[0, 0], [w, 0], [w, y1 - G], [0, y1 - G]], [[0, y1 + G], [w, y1 + G], [w, y2 - G], [0, y2 - G]], [[0, y2 + G], [x + 14 - G, y2 + G], [x - 14 - G, h], [0, h]], [[x + 14 + G, y2 + G], [w, y2 + G], [w, h], [x - 14 + G, h]]];
  }
  const plots: Plot[] = [], labels: { name: string; x: number; y: number }[] = [];
  D.forEach((shape, k) => {
    if (!groups[k].length) return;
    const top = Math.min(...shape.map(p => p[1])) + 24, x = (chord(shape, top - 8) || [shape[0][0], 0])[0]; labels.push({ name: names[k], x: Math.min(x + 3, w - names[k].length * 8), y: top - 8 });
    const list = [...groups[k]].sort((p, q) => q.weight - p.weight); split(clip(shape, 0, -1, -top), list.map(i => i.weight), 4, 11 + k * 5).forEach((s, j) => { if (s.length > 2) plots.push({ id: list[j].id, shape: s, at: centre(s) }); });
  });
  return { plots, labels };
}

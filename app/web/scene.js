/* The hero scene: painted in code, so it is original art and shifts with the time of day. */
const Scene = (() => {
  const TIMES = {
    morning: { sky: ['#f6cdc9', '#fbdcd2', '#fff0e4'], sun: '#fff6e6', sunY: .5, far: '#e9bfc0', mid: '#d7a3a9', near: '#bd8590', city: '#d9aeb3', water: ['#f8dcd6', '#e9bcc0'], lit: 0 },
    day: { sky: ['#f3c9d0', '#f9dcdc', '#fdf0ec'], sun: '#ffffff', sunY: .26, far: '#e6bec6', mid: '#d09fab', near: '#b27f8d', city: '#d6adb6', water: ['#f7dfe0', '#e6bcc5'], lit: 0 },
    evening: { sky: ['#dfa3ae', '#f0bdbb', '#fcdccb'], sun: '#fff0d6', sunY: .56, far: '#d49fa8', mid: '#b67a88', near: '#8f5868', city: '#b98290', water: ['#f3c8bf', '#cf949f'], lit: .5 },
  };
  // Each look maps the painting from dark to light, and has its own blossom.
  const LOOKS = {
    daylight: { ramp: ['#5d7f8c', '#8fb2bf', '#bcd6de', '#e4f0f2', '#f8f6ee'] },
    sage: { ramp: ['#456b53', '#7ea387', '#b0cbb1', '#dbe7d3', '#f7f5e2'], bloom: 'white' },
    harbor: { ramp: ['#34597d', '#6d96bb', '#a3c1dc', '#d3e2ef', '#f6f3ea'], bloom: 'white' },
    honey: { ramp: ['#8a6326', '#c79a4c', '#e6c480', '#f6e2b5', '#fff6df'], bloom: 'cream' },
    night: { ramp: ['#0a131b', '#14242f', '#1f3745', '#2f5265', '#54798a'], bloom: 'moon', cloud: .16, time: { sun: '#eef4f0', sunY: .2, lit: 1.6 } },
    rose: {},
  };
  const BLOOM = {
    pink: { T: [['#e88fa3', '#f8c6cf', '#fdebec'], ['#dd7a92', '#f3b0bd', '#fbdde0'], ['#c96880', '#e697a8', '#f3c3cb']], line: '#c4546f', shade: '150,60,85', petal: '#ee9fb0' },
    white: { T: [['#d9e2cf', '#f6f8f1', '#ffffff'], ['#cbd8c6', '#ecf1e8', '#fcfdfa'], ['#b4c6b6', '#dbe5da', '#f3f7f1']], line: '#8fa57f', shade: '50,80,80', petal: '#ffffff', wood: ['#4a4438', '#8b8a7a'] },
    cream: { T: [['#eeb867', '#fbe6bb', '#fffaec'], ['#e5a650', '#f6d79c', '#fff1d3'], ['#d48f3a', '#eec27c', '#fae2b4']], line: '#b9742a', shade: '130,85,20', petal: '#fff3d6', wood: ['#5e4120', '#a98a56'] },
    moon: { T: [['#7fa0b0', '#b9ced8', '#e3edf1'], ['#6b8c9d', '#a3bcc8', '#d2e0e6'], ['#547485', '#87a4b2', '#b7cad3']], line: '#547485', shade: '0,10,18', petal: '#cfe0e7', wood: ['#26343d', '#3c4f5a'] },
  };
  const look = () => LOOKS[document.documentElement.dataset.look || 'daylight'], bloom = () => BLOOM[look().bloom || 'pink'];
  const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const tone = h => { const R = look().ramp; if (!R) return h; const [a, b, c] = rgb(h), l = Math.max(0, Math.min(1, ((.299 * a + .587 * b + .114 * c) / 255 - .42) / .54)) * (R.length - 1), i = Math.min(R.length - 2, Math.floor(l)), p = rgb(R[i]), q = rgb(R[i + 1]); return '#' + p.map((v, k) => Math.round(v + (q[k] - v) * (l - i)).toString(16).padStart(2, '0')).join(''); };
  const tint = T => ({ ...T, sky: T.sky.map(tone), far: tone(T.far), mid: tone(T.mid), near: tone(T.near), city: tone(T.city), water: T.water.map(tone), ...look().time });
  const now = () => { const h = new Date().getHours(); return h < 5 ? 'evening' : h < 11 ? 'morning' : h < 17 ? 'day' : 'evening'; };
  const maker = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  function flower(size, r, kind) {
    const c = document.createElement('canvas'); c.width = c.height = size * 2; const g = c.getContext('2d');
    g.translate(size, size); g.scale(1, .68 + r() * .32); g.rotate(r() * 6.3);
    const L = size * .92, w = size * .52, B = bloom(), T = B.T[kind];
    for (let i = 0; i < 5; i++) {
      g.save(); g.rotate(i * Math.PI * 2 / 5 + (r() - .5) * .16); g.scale(.94 + r() * .12, .92 + r() * .1);
      const f = g.createRadialGradient(0, 0, size * .06, 0, -L * .35, L * .8); f.addColorStop(0, T[0]); f.addColorStop(.42, T[1]); f.addColorStop(1, T[2]);
      g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(-w * 1.05, -L * .3, -w * .95, -L * .98, -L * .1, -L); g.lineTo(0, -L * .88); g.lineTo(L * .1, -L); g.bezierCurveTo(w * .95, -L * .98, w * 1.05, -L * .3, 0, 0);
      g.fillStyle = f; g.shadowColor = `rgba(${B.shade},.28)`; g.shadowBlur = size * .09; g.fill(); g.shadowBlur = 0;
      g.strokeStyle = `rgba(${B.shade},.16)`; g.lineWidth = size * .018; for (const k of [-.12, 0, .12]) { g.beginPath(); g.moveTo(0, -L * .2); g.quadraticCurveTo(k * L, -L * .5, k * L * 1.5, -L * .76); g.stroke(); }
      g.restore();
    }
    g.strokeStyle = B.line; g.lineWidth = Math.max(.6, size * .025);
    for (let i = 0; i < 9; i++) { const a = r() * 6.3, d = size * (.16 + r() * .17), x = Math.cos(a) * d, y = Math.sin(a) * d; g.beginPath(); g.moveTo(0, 0); g.lineTo(x, y); g.stroke(); g.fillStyle = '#f6cf7e'; g.beginPath(); g.arc(x, y, size * .042, 0, 7); g.fill(); }
    return c;
  }

  function branches(g, W, H, u, seed, front) {
    const r = maker(seed), spots = [], sprites = [];
    for (let i = 0; i < 18; i++) sprites.push(flower(Math.round(30 * u * (devicePixelRatio || 1)), r, i % 9 === 0 ? 2 : i % 3 === 0 ? 1 : 0));
    const grow = (x, y, a, len, w, d) => {
      const bend = (r() - .5) * .5, n = 5; let px = x, py = y;
      for (let i = 1; i <= n; i++) {
        const b = a + bend * i / n, nx = px + Math.cos(b) * len / n, ny = py + Math.sin(b) * len / n;
        g.strokeStyle = (bloom().wood || ['#5b363c', '#a87680'])[front ? 0 : 1]; g.lineWidth = Math.max(.8, w * (1 - i / n * .4)); g.lineCap = 'round';
        g.beginPath(); g.moveTo(px, py); g.lineTo(nx, ny); g.stroke();
        if (front && w > 4 * u) { g.strokeStyle = bloom().wood ? 'rgba(200,200,185,.22)' : 'rgba(214,150,150,.35)'; g.lineWidth = w * .2; g.beginPath(); g.moveTo(px, py - w * .25); g.lineTo(nx, ny - w * .25); g.stroke(); }
        px = nx; py = ny; if (d < 3 || r() < .35) spots.push([px, py, d]);
        if (d > 0 && i > 1 && r() < .62) grow(px, py, b + (r() < .5 ? -1 : 1) * (.45 + r() * .5), len * (.5 + r() * .2), w * .55, d - 1);
      }
      if (d > 0) grow(px, py, a + bend + (r() - .5) * .4, len * .62, w * .58, d - 1);
    };
    const P = Math.PI;
    if (front) { grow(W + 12 * u, 34 * u, P * .96, 150 * u, 11 * u, 3); grow(W * .86, -14 * u, P * .72, 92 * u, 7 * u, 3); grow(W + 12 * u, H * .74, P * 1.1, 104 * u, 8 * u, 3); }
    else { grow(W + 8 * u, -6 * u, P * .87, 180 * u, 7 * u, 3); grow(W + 8 * u, H * .5, P * 1.02, 100 * u, 5 * u, 3); }
    const list = []; spots.forEach(([x, y, d]) => { const n = d === 0 ? 4 : 3; for (let i = 0; i < n; i++) list.push([x + (r() - .5) * 34 * u, y + (r() - .5) * 30 * u, (front ? 9 : 7) * u * (.65 + r() * .75)]); });
    list.forEach(([x, y, s]) => { const f = sprites[Math.floor(r() * sprites.length)]; g.save(); g.translate(x, y); g.rotate(r() * 6.3); g.drawImage(f, -s, -s, s * 2, s * 2); g.restore(); });
  }

  function paint(cv, time) {
    const T = tint(TIMES[time]), cloud = look().cloud || 1, W = cv.clientWidth, H = cv.clientHeight, q = Math.min(2, devicePixelRatio || 1); if (!W || !H) return;
    cv.width = W * q; cv.height = H * q; const g = cv.getContext('2d'); g.scale(q, q); const u = H / 380, r = maker(4211), hor = H * .69;
    const s = g.createLinearGradient(0, 0, 0, hor); T.sky.forEach((c, i) => s.addColorStop(i / 2, c)); g.fillStyle = s; g.fillRect(0, 0, W, H);
    const sx = W * .56, sy = H * T.sunY, sg = g.createRadialGradient(sx, sy, 0, sx, sy, 230 * u); sg.addColorStop(0, T.sun); sg.addColorStop(.09, T.sun); sg.addColorStop(.13, T.sun + 'aa'); sg.addColorStop(1, T.sun + '00'); g.fillStyle = sg; g.fillRect(0, 0, W, hor);
    g.save(); g.filter = `blur(${9 * u}px)`; for (let i = 0; i < 20; i++) { const x = W * (.2 + r() * .8), y = H * (.07 + r() * .4), l = (60 + r() * 150) * u; g.fillStyle = `rgba(255,246,242,${(.2 + r() * .3) * cloud})`; g.beginPath(); g.ellipse(x, y, l, (4 + r() * 8) * u, -.03, 0, 7); g.fill(); } g.restore();
    const ridge = (base, amp, col, k, haze) => { g.beginPath(); g.moveTo(0, hor); for (let x = 0; x <= W; x += 3) { const v = x / (150 * u); g.lineTo(x, hor - base * u - amp * u * (.5 + .5 * Math.sin(v * .8 + k)) - amp * .35 * u * Math.sin(v * 2.1 + k * 2) - amp * .08 * u * Math.sin(v * 7.3 + k)); } g.lineTo(W, hor); const f = g.createLinearGradient(0, hor - (base + amp) * u, 0, hor); f.addColorStop(0, col); f.addColorStop(1, haze); g.fillStyle = f; g.fill(); };
    ridge(40, 62, T.far, 1.2, T.sky[2]); ridge(16, 44, T.mid, 4.1, T.sky[2]);
    // city
    for (let x = W * .3; x < W * .79;) { const t = (x / W - .3) / .49, peak = Math.exp(-Math.pow((t - .5) / .22, 2)), w = (8 + r() * 13) * u, h = (12 + r() * 24 + peak * (26 + r() * 66)) * u; g.fillStyle = T.city; g.globalAlpha = .72 + r() * .28; g.fillRect(x, hor - h, w, h); if (r() < .22) g.fillRect(x + w * .42, hor - h - 12 * u, w * .14, 12 * u); g.globalAlpha = 1; for (let yy = hor - h + 4 * u; yy < hor - 4 * u; yy += 5 * u) for (let xx = x + 2 * u; xx < x + w - 2 * u; xx += 4 * u) if (r() < .42) { g.fillStyle = r() < T.lit * .5 ? 'rgba(255,226,160,.95)' : 'rgba(255,240,236,.34)'; g.fillRect(xx, yy, 1.6 * u, 2.2 * u); } x += w + r() * 5 * u; }
    // water
    const wg = g.createLinearGradient(0, hor, 0, H); wg.addColorStop(0, T.water[0]); wg.addColorStop(1, T.water[1]); g.fillStyle = wg; g.fillRect(0, hor, W, H - hor);
    g.save(); g.globalAlpha = .2; g.translate(0, hor * 2); g.scale(1, -1); g.filter = `blur(${2.5 * u}px)`; g.beginPath(); g.rect(0, hor - (H - hor), W, H - hor); g.clip(); g.drawImage(cv, 0, 0, W * q, hor * q, 0, 0, W, hor); g.restore();
    for (let i = 0; i < 130; i++) { const y = hor + Math.pow(r(), 1.5) * (H - hor), k = (y - hor) / (H - hor), near = Math.abs(1 - 0) && r() < .5, x = near ? sx + (r() - .5) * (50 + 170 * k) * u : W * r(); g.fillStyle = near ? T.sun : '#ffffff'; g.globalAlpha = near ? .5 : .17 * cloud; g.fillRect(x, y, (10 + 34 * k * r()) * u, (1 + k) * u); } g.globalAlpha = 1;
    // suspension bridge
    const by = hor - 9 * u, a = W * .27, b = W * .87, t1 = W * .42, t2 = W * .7, top = by - 88 * u; g.strokeStyle = g.fillStyle = T.near; g.lineWidth = 3.2 * u; g.beginPath(); g.moveTo(a, by); g.quadraticCurveTo((a + b) / 2, by - 9 * u, b, by); g.stroke();
    const deck = x => by - 9 * u * 2 * ((x - a) / (b - a)) * (1 - (x - a) / (b - a)), cable = x => x < t1 ? top + (by - top) * Math.pow((t1 - x) / (t1 - a), 1.25) : x > t2 ? top + (by - top) * Math.pow((x - t2) / (b - t2), 1.25) : top + 72 * u * (1 - Math.pow((x - (t1 + t2) / 2) / ((t2 - t1) / 2), 2));
    g.lineWidth = 1.7 * u; g.beginPath(); for (let x = a; x <= b; x += 3) g.lineTo(x, Math.min(cable(x), deck(x))); g.stroke(); g.lineWidth = .7 * u; g.globalAlpha = .75; for (let x = a + 9 * u; x < b; x += 9 * u) { g.beginPath(); g.moveTo(x, cable(x)); g.lineTo(x, deck(x)); g.stroke(); } g.globalAlpha = 1;
    for (const t of [t1, t2]) { for (const o of [-5.5, 3]) g.fillRect(t + o * u, top - 5 * u, 2.8 * u, hor + 9 * u - top); for (const y of [0, .3, .62]) g.fillRect(t - 5.5 * u, top + y * (by - top), 11 * u, 3 * u); g.fillRect(t - 9 * u, hor + 2 * u, 18 * u, 5 * u); }
    // near shore
    g.beginPath(); g.moveTo(W * .6, H); g.bezierCurveTo(W * .72, H * .9, W * .84, H * .84, W, H * .8); g.lineTo(W, H); g.fillStyle = T.near; g.fill();
    // blossom, back then front
    const back = document.createElement('canvas'); back.width = W * q; back.height = H * q; const bg = back.getContext('2d'); bg.scale(q, q); branches(bg, W, H, u, 91, false); g.save(); g.globalAlpha = .72; g.filter = `blur(${2 * u}px)`; g.drawImage(back, 0, 0, W, H); g.restore();
    branches(g, W, H, u, 2718, true);
  }

  let raf = 0;
  function petals(cv) {
    cancelAnimationFrame(raf); const W = cv.width = cv.clientWidth, H = cv.height = cv.clientHeight, g = cv.getContext('2d'), r = maker(77);
    const P = Array.from({ length: 16 }, () => ({ x: W * (.35 + r() * .65), y: r() * H, s: 4 + r() * 5, a: r() * 6, v: .22 + r() * .35, d: .3 + r() * .5, w: r() * 6 }));
    const draw = t => { if (!cv.isConnected) return; g.clearRect(0, 0, W, H); for (const p of P) { p.x -= p.d; p.y += p.v; p.a += .012; if (p.y > H + 10 || p.x < W * .3) { p.x = W * (.6 + Math.random() * .4); p.y = -10; } g.save(); g.translate(p.x + Math.sin(t / 900 + p.w) * 9, p.y); g.rotate(p.a); g.scale(1, .5 + .4 * Math.sin(t / 700 + p.w)); g.fillStyle = bloom().petal; g.beginPath(); g.moveTo(0, p.s); g.bezierCurveTo(-p.s, p.s * .3, -p.s * .8, -p.s, 0, -p.s * .7); g.bezierCurveTo(p.s * .8, -p.s, p.s, p.s * .3, 0, p.s); g.fill(); g.restore(); } if (!matchMedia('(prefers-reduced-motion:reduce)').matches) raf = requestAnimationFrame(draw); };
    draw(0);
  }
  return { paint, petals, now, flower, wood: () => (bloom().wood || ['', '#8a5660'])[1] };
})();
export default Scene;

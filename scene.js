// Backdrop: a gothic castle on a crag under one of three skies (morning, midday,
// night). The time of day comes from the device clock. Portrait screens get a
// taller version of the same scene, so phone and desktop images are close relatives.
// Everything is drawn per-pixel and is deterministic.
(function () {
  let W = 640;
  let H = 360;
  let buf = null;
  let T = null; // the active theme
  let DY = 0;   // vertical shift for terrain in portrait layouts

  const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const clamp01 = (t) => Math.max(0, Math.min(1, t));
  const mixHex = (a, b, t) => '#' + mix(hex(a), hex(b), t).map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
  const BAYER = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]];
  const bayer = (x, y) => (BAYER[y & 3][x & 3] + 0.5) / 16;

  // Deterministic noise in [0, 1).
  function noise(x, y) {
    let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263)) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  function put(x, y, c, a) {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const i = (y * W + x) * 4;
    const alpha = a === undefined ? 1 : a;
    buf[i] += (c[0] - buf[i]) * alpha;
    buf[i + 1] += (c[1] - buf[i + 1]) * alpha;
    buf[i + 2] += (c[2] - buf[i + 2]) * alpha;
    buf[i + 3] = 255;
  }
  const rectC = (x, y, w, h, c, a) => {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) put(i, j, c, a);
  };

  // ---------- Themes ----------
  const THEMES = {
    morning: {
      sky: [[0, '#6fb4ea'], [0.35, '#a9d8f2'], [0.6, '#ffd7c4'], [0.8, '#ffb48c'], [1, '#ffe2a6']],
      sun: { fx: 0.2, fy: 0.5, r: 15, core: '#fff3d2', halo: '#ffc98a', haloA: 0.4 },
      stars: false,
      clouds: { top: '#fff7f2', under: '#ffc9b5', alpha: 0.78, list: [{ x: 0.22, y: 0.2, s: 12, seed: 3 }, { x: 0.66, y: 0.27, s: 9, seed: 8 }, { x: 0.04, y: 0.45, s: 8, seed: 13 }] },
      far: ['#d9a1b8', '#bf7fa0', '#9c6188'],
      near: ['#a7b7e0', '#7f93c8', '#5e72a8'],
      fog: '#ffd0b8',
      hills: [['#c8f0a0', '#93d47a', '#6ab061'], ['#a8e88f', '#72c46e', '#4f9a58'], ['#8fd98a', '#4fa969', '#2f7d4a']],
      pine: ['#8fd29a', '#4f9e6a', '#2b6244'],
      stone: ['#ece4d6', '#c4b9a6', '#8c8072', '#4e463e'],
      roof: [['#7c8294', '#434a5c'], ['#7c8294', '#434a5c']],
      crag: ['#8a7c86', '#4f4454'],
      shadow: '#5c4e52',
      glow: 0.12,
      birds: true,
    },
    midday: {
      sky: [[0, '#2f7fd6'], [0.45, '#6cc0f5'], [0.8, '#c6ecff'], [1, '#f2fbff']],
      sun: { fx: 0.74, fy: 0.13, r: 17, core: '#fffbe0', halo: '#fff3b0', haloA: 0.45 },
      stars: false,
      clouds: { top: '#ffffff', under: '#c9dcee', alpha: 0.92, list: [{ x: 0.14, y: 0.16, s: 14, seed: 2 }, { x: 0.5, y: 0.26, s: 11, seed: 7 }, { x: 0.86, y: 0.38, s: 9, seed: 11 }] },
      far: ['#a9d2f0', '#7fb1de', '#5f8fc4'],
      near: ['#8fc1a6', '#5f9e84', '#3f7b66'],
      fog: '#d7efff',
      hills: [['#bff29a', '#8fdc74', '#65b65a'], ['#9fe48a', '#6fc96c', '#4a9f55'], ['#86d88a', '#4bb36a', '#2e8a4c']],
      pine: ['#9bdc9e', '#4e9f6b', '#2a6b49'],
      stone: ['#f2f0ea', '#cdc9bf', '#938f86', '#55534e'],
      roof: [['#6a7282', '#353b48'], ['#6a7282', '#353b48']],
      crag: ['#a3a09a', '#6e6b68'],
      shadow: '#4f6a6a',
      glow: 0.03,
      birds: true,
    },
    night: {
      sky: [[0, '#100a26'], [0.3, '#2b1d4f'], [0.55, '#5a2f6b'], [0.74, '#b0496a'], [0.88, '#ec7a5c'], [1, '#ffb873']],
      moon: { fx: 0.18, fy: 0.2, r: 18 },
      stars: true,
      clouds: { top: '#8a6ab0', under: '#3a2660', alpha: 0.6, list: [{ x: 0.33, y: 0.2, s: 12, seed: 4 }, { x: 0.66, y: 0.28, s: 9, seed: 9 }, { x: 0.2, y: 0.42, s: 8, seed: 14 }] },
      far: ['#6b4f8a', '#4e3a72', '#372a55'],
      near: ['#3d3360', '#2c2448', '#1d1834'],
      fog: '#d27d78',
      hills: [['#3f8f5c', '#2b6b45', '#1c4a33'], ['#4fa26a', '#33774d', '#225238'], ['#2f7a4c', '#1f5a3a', '#143a27']],
      pine: ['#5fae7c', '#2f7050', '#173d2c'],
      stone: ['#9f98ad', '#746d84', '#4d4760', '#262233'],
      roof: [['#4a4f60', '#22242f'], ['#4a4f60', '#22242f']],
      crag: ['#5d5274', '#2a2238'],
      shadow: '#2a2238',
      glow: 0.06,
      birds: true,
    },
  };

  // Local hour decides the scene: morning 5-11, midday 11-17, night otherwise.
  function timeOfDay(date) {
    const h = date.getHours() + date.getMinutes() / 60;
    if (h >= 5 && h < 11) return 'morning';
    if (h >= 11 && h < 17) return 'midday';
    return 'night';
  }

  // ---------- Sky ----------
  function drawSky() {
    const stops = T.sky.map(([t, c]) => [t, hex(c)]);
    const levels = 40;
    const at = (t) => {
      for (let s = 0; s < stops.length - 1; s++) {
        const [t0, c0] = stops[s];
        const [t1, c1] = stops[s + 1];
        if (t <= t1) return mix(c0, c1, (t - t0) / (t1 - t0));
      }
      return stops[stops.length - 1][1];
    };
    for (let y = 0; y < H; y++) {
      const f = (y / H) * levels;
      const base = Math.floor(f);
      const frac = f - base;
      for (let x = 0; x < W; x++) {
        const next = frac > bayer(x, y);
        put(x, y, at(Math.min(1, (base + (next ? 1 : 0)) / levels)));
      }
    }
  }

  function drawStars() {
    for (let i = 0; i < 260; i++) {
      const x = Math.floor(noise(i, 1) * W);
      const y = Math.floor(Math.pow(noise(i, 2), 1.4) * H * 0.5);
      const b = noise(i, 3);
      const c = b > 0.92 ? hex('#fff7d6') : mix(hex('#8e86c4'), hex('#e9e4ff'), b);
      put(x, y, c, 0.5 + b * 0.5);
      if (b > 0.96) {
        put(x - 1, y, c, 0.4);
        put(x + 1, y, c, 0.4);
        put(x, y - 1, c, 0.4);
        put(x, y + 1, c, 0.4);
      }
    }
  }

  function drawSun(cx, cy, r, s) {
    const halo = r * 4;
    const hc = hex(s.halo);
    for (let y = cy - halo; y <= cy + halo; y++) {
      for (let x = cx - halo; x <= cx + halo; x++) {
        const d = Math.hypot(x - cx, y - cy);
        if (d > r && d < halo) put(x, y, hc, Math.pow(1 - (d - r) / (halo - r), 2) * s.haloA);
      }
    }
    const core = hex(s.core);
    for (let y = cy - r; y <= cy + r; y++) {
      for (let x = cx - r; x <= cx + r; x++) {
        const dx = x - cx;
        const dy = y - cy;
        const d = Math.hypot(dx, dy);
        if (d > r) continue;
        let c = mix(core, hex('#ffe38a'), clamp01((dx + dy) / (2 * r) + 0.5));
        if (d > r - 1.2 && bayer(x, y) > 0.5) c = mix(c, hc, 0.6);
        put(x, y, c);
      }
    }
  }

  function drawMoon(cx, cy, r) {
    for (let y = cy - r * 4; y <= cy + r * 4; y++) {
      for (let x = cx - r * 4; x <= cx + r * 4; x++) {
        const d = Math.hypot(x - cx, y - cy);
        if (d > r && d < r * 4) put(x, y, hex('#ffe6b8'), Math.pow(1 - (d - r) / (3 * r), 2) * 0.22);
      }
    }
    for (let y = cy - r; y <= cy + r; y++) {
      for (let x = cx - r; x <= cx + r; x++) {
        const dx = x - cx;
        const dy = y - cy;
        const d = Math.hypot(dx, dy);
        if (d > r) continue;
        let c = mix(hex('#fff3d4'), hex('#e3c891'), clamp01((dx + dy) / (2 * r) + 0.5));
        const craters = [[-5, -4, 4], [4, 3, 3], [-2, 6, 2.5], [6, -6, 2]];
        for (const [ox, oy, rr] of craters) {
          if (Math.hypot(dx - ox, dy - oy) < rr) c = mix(c, hex('#b8a27a'), 0.6);
        }
        if (d > r - 1.2) c = mix(c, hex('#ffd9a0'), 0.7);
        put(x, y, c);
      }
    }
  }

  // ---------- Clouds ----------
  // Cumulus clouds: clusters of soft puffs. Each puff is lit from above and
  // shaded underneath, and the base is flat, as on a real cumulus.
  function cloudPuffs(cx, baseY, sz, seed) {
    const n = 7 + Math.floor(noise(seed, 5) * 5);
    const puffs = [];
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      const lift = Math.sin(Math.PI * t); // taller in the middle
      const r = sz * (0.3 + 0.3 * lift + 0.12 * noise(seed, i));
      puffs.push({
        x: cx + (t - 0.5) * sz * 2.6 + (noise(i, seed + 7) - 0.5) * sz * 0.4,
        y: baseY - r * 0.5 - lift * sz * 0.5,
        r,
      });
    }
    return puffs;
  }

  function drawClouds() {
    const top = hex(T.clouds.top);
    const under = hex(T.clouds.under);
    T.clouds.list.forEach((c) => {
      const cx = Math.round(c.x * W);
      const baseY = Math.round(c.y * H);
      cloudPuffs(cx, baseY, c.s, c.seed).forEach((p) => {
        const reach = Math.ceil(p.r) + 1;
        for (let y = Math.floor(p.y - reach); y <= Math.ceil(p.y + reach); y++) {
          if (y > baseY + 1) continue; // flat underside
          for (let x = Math.floor(p.x - reach); x <= Math.ceil(p.x + reach); x++) {
            const cover = clamp01((p.r - Math.hypot(x - p.x, y - p.y)) / 1.2);
            if (cover <= bayer(x, y)) continue; // dithered, pixel-art edge
            const lit = mix(under, top, clamp01(0.5 + (p.y - y) / (p.r * 1.4)));
            const shade = y >= baseY - 1 ? 0.4 : 0;
            put(((x % W) + W) % W, y, mix(lit, under, shade), T.clouds.alpha);
          }
        }
      });
    });
  }

  // ---------- Terrain ----------
  function ridge(heightAt, colours, opts = {}) {
    const [light, base, dark] = colours.map(hex);
    for (let x = 0; x < W; x++) {
      const top = Math.round(heightAt(x));
      for (let y = top; y < H; y++) {
        const t = (y - top) / Math.max(1, H - top);
        let c = t < 0.4 ? mix(light, base, t / 0.4) : mix(base, dark, (t - 0.4) / 0.6);
        if (y === top) c = light;
        if (opts.strata && y > top + 2 && noise(x >> 2, y) > 0.88) c = mix(c, dark, 0.5);
        if (opts.grain && y > top + 1 && noise(x, y) > 0.9) c = mix(c, dark, 0.35);
        if (opts.flowers && y > top + 2 && noise(x * 3, y * 5) > 0.994) {
          c = noise(y, x) > 0.5 ? hex('#ff9fbf') : hex('#ffe27a');
        }
        put(x, y, c);
      }
    }
  }

  function mist(yc, h, col, strength) {
    const c = hex(col);
    for (let y = Math.round(yc - h); y <= yc + h; y++) {
      const k = 1 - Math.abs(y - yc) / h;
      for (let x = 0; x < W; x++) {
        const n = 0.6 + 0.4 * Math.sin(x * 0.03 + y * 0.2) * noise(x >> 3, y);
        put(x, y, c, strength * k * n);
      }
    }
  }

  // Gothic pine: stacked, jagged tiers, lit on the left.
  function pine(cx, base, h, w, pal) {
    const [light, mid, dark] = pal.map(hex);
    for (let dy = 0; dy < h; dy++) {
      const y = base - h + dy;
      const tier = dy % 7;
      const hw = (dy / h) * (w / 2) * (tier < 2 ? 0.7 : 1);
      for (let x = Math.floor(cx - hw); x <= cx + hw; x++) {
        const c = x < cx - hw * 0.25 ? light : x > cx + hw * 0.5 ? dark : mid;
        put(x, y, c);
      }
    }
    trunk(cx, base);
  }

  // A trunk with a lit left side, a dark right side, bark streaks and a flared base.
  function trunk(cx, base) {
    const light = hex('#7a5a46');
    const mid = hex('#4f3a36');
    const dark = hex('#24181f');
    for (let dy = 0; dy < 5; dy++) {
      const flare = dy >= 3 ? 2 : 1; // roots spread at the bottom
      for (let x = cx - flare; x <= cx + flare; x++) {
        let c = x < cx ? light : x > cx ? dark : mid;
        if (flare === 2 && Math.abs(x - cx) === 2) c = mix(c, dark, 0.4);
        if (noise(x * 3, base + dy) > 0.72) c = mix(c, dark, 0.45); // bark streak
        if (dy === 0) c = mix(c, [0, 0, 0], 0.35); // shadow under the branches
        put(x, base + dy, c);
      }
    }
  }

  // ---------- Castle ----------
  // A stone block with brick courses, lit from the left edge.
  function stone(x0, y0, x1, y1) {
    const [L, B, D, M] = T.stone.map(hex);
    const w = x1 - x0;
    for (let y = y0; y < y1; y++) {
      const row = y - y0;
      const course = Math.floor(row / 5);
      const off = (course % 2) * 4;
      for (let x = x0; x < x1; x++) {
        const frac = (x - x0) / w;
        let c = frac < 0.2 ? L : frac > 0.8 ? D : B;
        const bx = Math.floor((x - x0 + off) / 9);
        const tone = (noise(bx, course) - 0.5) * 0.35;
        c = tone > 0 ? mix(c, [255, 255, 255], tone * 0.4) : mix(c, [0, 0, 0], -tone * 0.5);
        if (row % 5 === 4) c = M;
        else if ((x - x0 + off) % 9 === 8) c = M;
        if (y === y0) c = mix(c, [255, 240, 230], 0.55);
        put(x, y, c);
      }
    }
  }

  // Pointed-arch (lancet) window with mullion and glass.
  function lancet(cx, y, w, h, glassL, glassR) {
    const r = w / 2;
    const archH = Math.round(w * 0.9);
    const frame = hex('#241c33');
    for (let yy = y - archH - 1; yy < y + h + 1; yy++) {
      let half;
      if (yy < y) {
        const dy = yy - (y - archH);
        half = r * Math.pow(Math.max(0, dy) / archH, 0.75);
      } else {
        half = r;
      }
      for (let xx = Math.floor(cx - half - 1); xx <= Math.ceil(cx + half + 1); xx++) {
        const dx = xx - cx;
        if (Math.abs(dx) > half - 0.5 && Math.abs(dx) <= half + 1) {
          put(xx, yy, frame);
          continue;
        }
        if (Math.abs(dx) > half) continue;
        const t = (yy - (y - archH)) / (archH + h);
        const glass = dx < 0 ? hex(glassL) : hex(glassR);
        let c = mix(glass, [40, 26, 40], t * 0.4);
        if (Math.abs(dx) < 0.6) c = frame;
        if (Math.abs(yy - (y + h * 0.42)) < 0.6) c = frame;
        put(xx, yy, c);
      }
    }
  }

  // Rose window: radial stained-glass segments inside a ring.
  function rose(cx, cy, r) {
    const seg = ['#ff7a8a', '#ffd27a', '#7ad0ff', '#c58bff', '#ffb36b', '#8be3a6', '#ff9ad6', '#ffe9a6'];
    const frame = hex('#241c33');
    for (let y = cy - r - 1; y <= cy + r + 1; y++) {
      for (let x = cx - r - 1; x <= cx + r + 1; x++) {
        const dx = x - cx;
        const dy = y - cy;
        const d = Math.hypot(dx, dy);
        if (d > r + 1) continue;
        if (d > r - 1.2) {
          put(x, y, frame);
          continue;
        }
        const a = (Math.atan2(dy, dx) + Math.PI) / (Math.PI * 2);
        const k = Math.floor(a * 8) % 8;
        let c = mix(hex(seg[k]), [40, 20, 40], clamp01(d / r) * 0.35);
        if (d < 1.6 || Math.abs(dx) < 0.5 || Math.abs(dy) < 0.5) c = frame;
        if (d > r * 0.45 && d < r * 0.55) c = mix(c, frame, 0.5);
        put(x, y, c);
      }
    }
  }

  // Steep shingled spire or conical roof, lit on the left face.
  function spire(cx, tip, baseY, halfW, roofPair) {
    const lit = hex((roofPair || T.roof[0])[0]);
    const shade = hex((roofPair || T.roof[0])[1]);
    const stoneEdge = hex(T.stone[0]);
    const h = baseY - tip;
    for (let y = tip; y <= baseY; y++) {
      const t = (y - tip) / Math.max(1, h);
      const hw = t * halfW;
      for (let x = Math.floor(cx - hw); x <= Math.ceil(cx + hw); x++) {
        const side = (x - cx) / Math.max(1, hw);
        let c = side < -0.15 ? lit : side > 0.2 ? shade : mix(lit, shade, 0.4);
        if ((y - tip) % 4 === 3) c = mix(c, [0, 0, 0], 0.35); // slate courses
        put(x, y, c);
      }
      // Crockets: small stone knobs on the spire edges, every few rows.
      if (halfW >= 9 && (y - tip) % 6 === 4 && y - tip > 4) {
        put(Math.round(cx - hw) - 1, y, stoneEdge);
        put(Math.round(cx + hw) + 1, y, stoneEdge);
      }
    }
  }

  function pinnacle(cx, tip, baseY, halfW) {
    spire(cx, tip, baseY, halfW, T.roof[1]);
    put(cx, tip - 1, hex('#ffe2a0'));
    put(cx, tip - 2, hex('#ffe2a0'), 0.6);
  }

  // Flying buttress: a diagonal stone brace.
  function buttress(x0, y0, x1, y1, t) {
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2;
    const [L, B, , M] = T.stone.map(hex);
    for (let i = 0; i <= steps; i++) {
      const k = i / steps;
      const x = Math.round(x0 + (x1 - x0) * k);
      const y = Math.round(y0 + (y1 - y0) * k);
      rectC(x, y, t, t, B);
      put(x, y, L);
      put(x, y + t, M);
    }
  }

  function banner(x, y, h, w) {
    for (let j = 0; j < h; j++) {
      const sway = Math.round(Math.sin(j * 0.25) * 1);
      for (let i = 0; i < w; i++) {
        const c = i < w / 2 ? hex('#3a2c4c') : hex('#261d36');
        put(x + i + sway * (j / h), y + j, c);
      }
    }
    const cxB = x + w / 2;
    const cyB = y + h * 0.4;
    for (let yy = -3; yy <= 3; yy++) {
      for (let xx = -3; xx <= 3; xx++) {
        if (xx * xx + yy * yy <= 9) put(Math.round(cxB + xx), Math.round(cyB + yy), hex('#f2c96b'));
      }
    }
  }

  // Dark arched gate with a warm glow and a portcullis grid.
  function gate(cx, base, w, h) {
    const r = w / 2;
    const archTop = base - h + r;
    for (let yy = base - h; yy < base; yy++) {
      let half = r;
      if (yy < archTop) half = r * Math.sqrt(Math.max(0, 1 - Math.pow((archTop - yy) / r, 2)));
      for (let xx = Math.floor(cx - r); xx <= Math.ceil(cx + r); xx++) {
        if (Math.abs(xx - cx) > half) continue;
        const t = (yy - (base - h)) / h;
        let c = mix(hex('#ffcf6b'), hex('#ff7d3c'), t);
        if ((xx - cx + 100) % 3 === 0 || yy % 3 === 0) c = mix(c, hex('#1a1220'), 0.7);
        put(xx, yy, c);
      }
    }
    for (let yy = base - h - 2; yy < base; yy++) {
      for (let xx = Math.floor(cx - r - 2); xx <= Math.ceil(cx + r + 2); xx++) {
        const dx = Math.abs(xx - cx);
        if (dx > r && dx <= r + 2 && yy > archTop - 2) put(xx, yy, hex(T.stone[2]));
      }
    }
  }

  function castle(cx, gy) {
    // Crag beneath the castle.
    const [cragA, cragB] = T.crag.map(hex);
    for (let x = cx - 150; x <= cx + 150; x++) {
      const edge = Math.abs(x - cx) / 150;
      const top = gy - 6 + Math.round(edge * edge * 14 + noise(x, 9) * 3);
      for (let y = top; y < H; y++) {
        const depth = (y - top) / Math.max(1, H - top);
        let c = mix(cragA, cragB, depth);
        if (noise(x >> 1, y >> 2) > 0.8) c = mix(c, [20, 14, 26], 0.5);
        put(x, y, c);
      }
    }

    // Curtain wall with crenellations and lancet slits.
    const wallTop = gy - 46;
    stone(cx - 118, wallTop, cx + 118, gy);
    for (let x = cx - 118; x < cx + 118; x += 9) stone(x, wallTop - 5, x + 5, wallTop);
    for (let x = cx - 104; x <= cx + 104; x += 22) lancet(x, wallTop + 14, 5, 12, '#ffd27a', '#ff9a4a');

    // Outer towers.
    stone(cx - 124, gy - 74, cx - 108, gy);
    spire(cx - 116, gy - 104, gy - 74, 12);
    lancet(cx - 116, gy - 58, 5, 12, '#7ad0ff', '#c58bff');

    stone(cx + 106, gy - 84, cx + 122, gy);
    spire(cx + 114, gy - 120, gy - 84, 12, T.roof[1]);
    lancet(cx + 114, gy - 68, 5, 12, '#ffd27a', '#ff7a8a');

    // Mid towers.
    stone(cx - 80, gy - 100, cx - 58, gy);
    spire(cx - 69, gy - 146, gy - 100, 15);
    lancet(cx - 69, gy - 82, 6, 14, '#ffcf6b', '#ff8a3d');

    stone(cx + 56, gy - 112, cx + 78, gy);
    spire(cx + 67, gy - 166, gy - 112, 15, T.roof[1]);
    lancet(cx + 67, gy - 94, 6, 14, '#7ad0ff', '#c58bff');

    // Pinnacles along the curtain wall, a gothic skyline detail.
    [cx - 96, cx - 48, cx + 48, cx + 96].forEach((x) => {
      // The base runs down into the wall, so the pinnacle is joined to the castle.
      stone(x - 3, wallTop - 14, x + 3, wallTop + 2);
      pinnacle(x, wallTop - 30, wallTop - 14, 3);
    });

    // Flying buttresses from the keep to the towers.
    buttress(cx - 30, gy - 92, cx - 58, gy - 58, 3);
    buttress(cx + 30, gy - 100, cx + 56, gy - 70, 3);

    // Central keep.
    const keepW = 64;
    const keepL = cx - keepW / 2;
    const keepTop = gy - 134;
    stone(keepL, keepTop, keepL + keepW, gy);
    pinnacle(keepL + 4, keepTop - 36, keepTop, 4);
    pinnacle(keepL + keepW - 4, keepTop - 36, keepTop, 4);
    spire(cx, keepTop - 88, keepTop, 22);
    put(cx, keepTop - 90, hex('#ffe2a0'));
    put(cx, keepTop - 91, hex('#ffe2a0'));
    rectC(cx - 1, keepTop - 94, 3, 6, hex('#241c33'));
    rose(cx, keepTop + 26, 9);
    lancet(cx - 14, keepTop + 48, 6, 16, '#ffcf6b', '#ff8a3d');
    lancet(cx + 14, keepTop + 48, 6, 16, '#7ad0ff', '#c58bff');
    lancet(cx, keepTop + 74, 6, 14, '#ffd27a', '#ff9a4a');
    banner(cx - 25, keepTop + 6, 16, 7);
    banner(cx + 19, keepTop + 6, 16, 7);

    // Far outer towers.
    stone(cx - 148, gy - 58, cx - 134, gy);
    spire(cx - 141, gy - 86, gy - 58, 9);
    stone(cx + 136, gy - 66, cx + 150, gy);
    spire(cx + 143, gy - 96, gy - 66, 9, T.roof[1]);

    gate(cx, gy, 18, 26);
  }

  // Warm light from the windows spilling onto the mist below.
  function glow(cx, gy) {
    if (T.glow <= 0) return;
    for (let y = gy - 40; y < gy + 20; y++) {
      for (let x = cx - 140; x <= cx + 140; x++) {
        const d = Math.abs(x - cx) / 140 + Math.abs(y - gy) / 40;
        if (d < 1) put(x, y, hex('#ff9a55'), T.glow * (1 - d));
      }
    }
  }

  // Each layer is painted on its own and stacked in the page. Only the clouds,
  // pines and birds move; everything else is fixed.

  // Paints fn onto a blank buffer of the given size and returns float RGBA.
  function paint(w, h, bg, fn) {
    const saved = [W, H, buf];
    W = w;
    H = h;
    buf = new Float32Array(w * h * 4);
    for (let i = 0; i < buf.length; i += 4) {
      buf[i] = bg;
      buf[i + 1] = bg;
      buf[i + 2] = bg;
      buf[i + 3] = 255;
    }
    fn();
    const out = buf;
    [W, H, buf] = saved;
    return out;
  }

  // An opaque layer, such as the sky, needs only one painting.
  function opaque(w, h, fn) {
    const b = paint(w, h, 0, fn);
    const out = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < out.length; i += 4) {
      out[i] = b[i];
      out[i + 1] = b[i + 1];
      out[i + 2] = b[i + 2];
      out[i + 3] = 255;
    }
    return out;
  }

  // A layer with transparency: paint it over black and over white. The
  // difference between the two gives its alpha, so it stacks cleanly.
  function matte(w, h, fn) {
    const black = paint(w, h, 0, fn);
    const white = paint(w, h, 255, fn);
    const out = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < black.length; i += 4) {
      const diff = (white[i] - black[i]) + (white[i + 1] - black[i + 1]) + (white[i + 2] - black[i + 2]);
      const a = clamp01(1 - diff / 765);
      if (a < 0.004) continue;
      out[i] = black[i] / a;
      out[i + 1] = black[i + 1] / a;
      out[i + 2] = black[i + 2] / a;
      out[i + 3] = a * 255;
    }
    return out;
  }

  function toCanvas(bytes, w, h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    c.className = 'scene-layer';
    c.getContext('2d').putImageData(new ImageData(bytes, w, h), 0, 0);
    return c;
  }

  // Two copies side by side, so the clouds can drift and wrap with no seam.
  function doubleWidth(bytes, w, h) {
    const row = w * 4;
    const out = new Uint8ClampedArray(row * 2 * h);
    for (let y = 0; y < h; y++) {
      const src = bytes.subarray(y * row, y * row + row);
      out.set(src, y * row * 2);
      out.set(src, y * row * 2 + row);
    }
    return out;
  }

  // Height of the distant mountain line at x.
  const farRidge = (x) => 190 + DY + 22 * Math.sin(x * 0.012) + 12 * Math.sin(x * 0.034 + 2) + 5 * Math.sin(x * 0.09);

  // Terrain that sits in front of the clouds and behind the pines.
  function drawFrontA(cx, gy) {
    ridge(farRidge, T.far, { strata: true });
    mist(224 + DY, 12, T.fog, 0.25);
    ridge((x) => 226 + DY + 10 * Math.sin(x * 0.02 + 1) + 6 * Math.sin(x * 0.07 + 3), T.near, { grain: true });
    castle(cx, gy);
    glow(cx, gy);
    mist(262 + DY, 16, T.fog, 0.22);
    ridge((x) => 276 + DY + 5 * Math.sin(x * 0.03 + 2) + 3 * Math.sin(x * 0.09), T.hills[0], { grain: true });
    ridge(hillTop, T.hills[1], { grain: true, flowers: true });
  }

  // Height of the nearest hill at x.
  const frontRidge = (x) => 330 + DY + 3 * Math.sin(x * 0.05 + 4);

  // The nearest hill, drawn in front of the far scenery and behind the pines' bases.
  function drawFrontB() {
    ridge(frontRidge, T.hills[2], { grain: true });
  }

  // Each pine is its own small sprite, so it can sway from its base.
  function buildPines(list) {
    return list.map(([fx, fb, h, w, far], i) => {
      const pal = far ? T.pine.map((c) => mixHex(c, T.fog, far === 2 ? 0.55 : 0.35)) : T.pine;
      const cxp = Math.round(fx * W);
      const base = Math.round(fb * H);
      const pad = 3;
      const half = Math.ceil(w / 2) + pad;
      const x0 = cxp - half;
      const y0 = base - h - pad;
      const bw = half * 2 + 1;
      const bh = base + 5 - y0;
      const bytes = matte(bw, bh, () => pine(cxp - x0, base - y0, h, w, pal));
      const amp = far === 2 ? 0.5 : far ? 0.7 : h > 50 ? 2.2 : 1.5;
      return { canvas: toCanvas(bytes, bw, bh), x0, y0, bw, bh, h, baseRow: base - y0, phase: i * 1.7, amp };
    });
  }

  function birdFlock(list) {
    return list.map(([fx, fy], i) => ({ x0: fx * W, y: fy * H, v: 1.6 + (i % 3) * 0.5, phase: i * 2.1 }));
  }

  const WING_UP = [[-2, -2], [-1, -1], [0, 0], [1, -1], [2, -2]];
  const WING_DOWN = [[-2, -1], [-1, 0], [0, 0], [1, 0], [2, -1]];

  // ---------- Motion ----------
  const motion = { raf: 0, start: 0, last: -1, still: false, pines: [], horse: null, birds: [], pinesCtx: null, birdsCtx: null };

  // Wind strength over time: a few overlapping slow waves, so gusts come and go.
  const gust = (t) => clamp01(0.5 + 0.35 * Math.sin(t * 0.31) + 0.25 * Math.sin(t * 0.83 + 1.3) + 0.12 * Math.sin(t * 2.1));

  // Each row of a tree moves by an amount that depends on its height: the base
  // stays still, the top bends most. Gusts reach the top a moment after the base,
  // and small branch flutter is layered on top.
  function drawPines(t) {
    const ctx = motion.pinesCtx;
    ctx.clearRect(0, 0, W, H);
    drawHorses(t); // the horse runs behind the trees, so it is drawn first
    const k = motion.still ? 0 : 1;
    motion.pines.forEach((p) => {
      for (let r = 0; r < p.bh; r++) {
        const hab = clamp01((p.baseRow - r) / p.h); // 0 at the base, 1 at the tip
        const lagged = gust(t - hab * 0.6);
        const bend = Math.pow(hab, 1.8) * p.amp * lagged * Math.sin((t * 2 * Math.PI) / 4.2 - hab * 1.4 + p.phase);
        const flutter = hab * p.amp * 0.25 * Math.sin((t * 2 * Math.PI) / 1.1 + r * 0.9 + p.phase);
        ctx.drawImage(p.canvas, 0, r, p.bw, 1, p.x0 + k * (bend + flutter), p.y0 + r, p.bw, 1);
      }
    });
  }

  // Galloping horses, drawn from shapes: a barrel body, arched neck, head with
  // ears, flowing mane and tail, and jointed legs. Shading and outline come from
  // the shapes, so every frame of the gallop looks like the same horse.
  const HORSE_W = 34;
  const HORSE_H = 30;
  const HORSE_GROUND = 27;
  const HORSE_SCALE = 0.7; // drawn a little smaller than the sprite

  const COATS = {
    bay: { body: ['#5a3520', '#8a5a36', '#b07a4c'], mane: ['#2a1709', '#3d2412', '#553420'], hoof: '#1c120a', line: '#1c0f07' },
    grey: { body: ['#8c939e', '#c4c9d1', '#eef0f4'], mane: ['#4a4f5a', '#6b717c', '#8c939e'], hoof: '#2a2e36', line: '#23262d' },
    black: { body: ['#14111a', '#2b2634', '#4a4456'], mane: ['#0a090d', '#18151e', '#2b2634'], hoof: '#000000', line: '#050407' },
  };

  // The shapes for one frame of the gallop. ph is the stride phase.
  function horseShapes(ph) {
    const S = [];
    const ell = (cx, cy, rx, ry, part) => S.push({ k: 'e', cx, cy, rx, ry, part });
    const cap = (ax, ay, bx, by, r, part) => S.push({ k: 'c', ax, ay, bx, by, r, part });
    const bob = -0.6 * Math.abs(Math.sin(ph));
    // Body
    ell(7, 15 + bob, 5, 6, 'body');     // hindquarters
    ell(15, 16 + bob, 8.5, 5.5, 'body'); // barrel
    ell(23, 15 + bob, 4.5, 5.5, 'body'); // chest
    cap(23, 12 + bob, 27, 6, 3.2, 'body'); // neck
    // Head and ears
    ell(29.5, 6, 3.8, 2.6, 'body');
    ell(32.5, 8.5, 2, 1.6, 'body'); // muzzle
    cap(28, 3, 28.5, 0.8, 0.9, 'body');
    cap(29.8, 3, 30.2, 0.9, 0.9, 'body');
    // Flowing mane along the crest, and a tail that lifts and sways.
    const sway = Math.sin(ph) * 0.5;
    cap(26, 3.5, 22 + sway, 5.5, 1.3, 'mane');
    cap(22 + sway, 5.5, 18 + sway, 8, 1.2, 'mane');
    cap(18 + sway, 8, 15 + sway, 10.5, 1.0, 'mane');
    cap(7, 12 + bob, 3, 14 + sway, 1.5, 'mane');
    cap(3, 14 + sway, 1, 19 + sway * 1.5, 1.2, 'mane');
    cap(1, 19 + sway * 1.5, 1.5, 23 + sway * 2, 1.0, 'mane');
    // Legs: the near pair and far pair swing out of step.
    const leg = (baseX, lp, top) => {
      const kneeX = baseX + 1.8 * Math.sin(lp);
      const hoofX = baseX + 3.2 * Math.sin(lp);
      const hoofY = HORSE_GROUND - 2.2 * Math.max(0, Math.cos(lp));
      cap(baseX, top + bob, kneeX, 23.5, 1.6, 'body');
      cap(kneeX, 23.5, hoofX, hoofY - 0.5, 1.1, 'body');
      cap(hoofX, hoofY - 0.5, hoofX + 0.5, hoofY, 1.0, 'hoof');
    };
    leg(22, ph, 20);
    leg(21, ph + Math.PI, 20);
    leg(10, ph + Math.PI / 2, 20);
    leg(9, ph + (3 * Math.PI) / 2, 20);
    return S;
  }

  function horseSdf(s, x, y) {
    if (s.k === 'e') {
      const dx = (x - s.cx) / s.rx;
      const dy = (y - s.cy) / s.ry;
      return (Math.sqrt(dx * dx + dy * dy) - 1) * Math.min(s.rx, s.ry);
    }
    const px = x - s.ax;
    const py = y - s.ay;
    const vx = s.bx - s.ax;
    const vy = s.by - s.ay;
    const t = clamp01((px * vx + py * vy) / (vx * vx + vy * vy));
    return Math.hypot(px - vx * t, py - vy * t) - s.r;
  }

  // Paints one frame of a horse in the given coat. Shading is in three bands,
  // lit from above, with a dark outline round the whole silhouette.
  function paintHorse(frame, coat) {
    const shapes = horseShapes((frame * Math.PI) / 2);
    const inside = new Uint8Array(HORSE_W * HORSE_H);
    const color = new Array(HORSE_W * HORSE_H);
    for (let y = 0; y < HORSE_H; y++) {
      for (let x = 0; x < HORSE_W; x++) {
        const px = x + 0.5;
        const py = y + 0.5;
        let best = Infinity;
        let owner = null;
        shapes.forEach((s) => {
          const d = horseSdf(s, px, py);
          if (d < best) {
            best = d;
            owner = s;
          }
        });
        const i = y * HORSE_W + x;
        if (best > 0 || !owner) continue;
        inside[i] = 1;
        const ramp = owner.part === 'hoof' ? [coat.hoof, coat.hoof, coat.hoof] : owner.part === 'mane' ? coat.mane : coat.body;
        const mid = owner.k === 'e' ? owner.cy : (owner.ay + owner.by) / 2;
        const rad = owner.k === 'e' ? owner.ry : owner.r;
        const lit = clamp01(0.5 + ((mid - py) / Math.max(1, rad)) * 0.8);
        color[i] = lit < 0.4 ? ramp[0] : lit > 0.7 ? ramp[2] : ramp[1];
      }
    }
    const bytes = new Uint8ClampedArray(HORSE_W * HORSE_H * 4);
    for (let y = 0; y < HORSE_H; y++) {
      for (let x = 0; x < HORSE_W; x++) {
        const i = y * HORSE_W + x;
        if (!inside[i]) continue;
        const edge = x === 0 || y === 0 || x === HORSE_W - 1 || y === HORSE_H - 1
          || !inside[i - 1] || !inside[i + 1] || !inside[i - HORSE_W] || !inside[i + HORSE_W];
        const c = edge ? hex(coat.line) : hex(color[i]);
        bytes[i * 4] = c[0];
        bytes[i * 4 + 1] = c[1];
        bytes[i * 4 + 2] = c[2];
        bytes[i * 4 + 3] = 255;
      }
    }
    return toCanvas(bytes, HORSE_W, HORSE_H);
  }

  const horseCache = {};
  function horseFramesFor(coatName) {
    if (!horseCache[coatName]) {
      const coat = COATS[coatName];
      horseCache[coatName] = [0, 1, 2, 3].map((f) => paintHorse(f, coat));
    }
    return horseCache[coatName];
  }

  // Height of the hill that the horses run along.
  const hillTop = (x) => 302 + DY + 4 * Math.sin(x * 0.045 + 1) + 2 * Math.sin(x * 0.13);

  // One brown horse crosses the hill now and then, from left to right. It is
  // out of sight for most of the cycle.
  const HORSE_CYCLE = 90; // seconds between crossings
  const HORSE_RUN = 16;   // seconds it takes to cross
  const HORSE_FIRST = 30; // seconds before the first crossing

  function drawHorses(t) {
    const h = motion.horse;
    if (!h) return;
    const phase = (t + HORSE_CYCLE - HORSE_FIRST) % HORSE_CYCLE;
    if (phase > HORSE_RUN) return;
    const span = W + HORSE_W * 2;
    const x = -HORSE_W + (phase / HORSE_RUN) * span;
    const frame = Math.floor(phase * 4) % 4;
    const y = Math.round(hillTop(x + HORSE_W / 2) + 5 - HORSE_GROUND * HORSE_SCALE);
    const ctx = motion.pinesCtx;
    // Pixel art, so scale without smoothing.
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(h.frames[frame], Math.round(x), y, HORSE_W * HORSE_SCALE, HORSE_H * HORSE_SCALE);
    ctx.imageSmoothingEnabled = true;
  }

  function drawBirds(t) {
    const ctx = motion.birdsCtx;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#1a1226';
    const span = W + 16;
    motion.birds.forEach((b) => {
      const x = ((((b.x0 + b.v * t + 8) % span) + span) % span) - 8;
      const y = b.y + Math.sin(t * 0.8 + b.phase) * 1.2;
      const wings = Math.floor(t * 4 + b.phase) % 2 === 0 ? WING_UP : WING_DOWN;
      wings.forEach(([dx, dy]) => ctx.fillRect(Math.round(x + dx), Math.round(y + dy), 1, 1));
    });
  }

  function frame(now) {
    // Ask for the next frame first, so one bad frame can never stop the animation.
    motion.raf = requestAnimationFrame(frame);
    const t = Math.max(0, (now - motion.start) / 1000);
    if (t - motion.last >= 1 / 30) {
      motion.last = t;
      drawPines(t);
    }
    drawBirds(t);
  }

  function stopMotion() {
    cancelAnimationFrame(motion.raf);
    motion.raf = 0;
  }

  function startMotion() {
    stopMotion();
    motion.still = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    motion.start = performance.now();
    motion.last = -1;
    if (motion.still) {
      drawPines(0);
      drawBirds(0);
      return;
    }
    motion.raf = requestAnimationFrame(frame);
  }

  // Fits every layer to the screen the way the old canvas did (cover, anchored
  // 80% across and 60% down), so the castle stays in frame.
  function layoutScene(container) {
    const vw = container.clientWidth;
    const vh = container.clientHeight;
    const s = Math.max(vw / W, vh / H);
    const dw = W * s;
    const dh = H * s;
    const ox = (vw - dw) * 0.8;
    const oy = (vh - dh) * 0.6;
    container.querySelectorAll('.scene-layer').forEach((el) => {
      el.style.left = ox + 'px';
      el.style.top = oy + 'px';
      el.style.width = (el.classList.contains('scene-clouds') ? dw * 2 : dw) + 'px';
      el.style.height = dh + 'px';
    });
  }

  // opts: { time, portrait } override the device. Returns the layout shown.
  function drawScene(container, opts = {}) {
    const portrait = opts.portrait !== undefined ? opts.portrait : window.innerHeight > window.innerWidth;
    // ?time=morning|midday|night overrides the device clock, for previewing.
    const forced = opts.time || new URLSearchParams(window.location.search).get('time');
    const time = THEMES[forced] ? forced : timeOfDay(new Date());
    T = THEMES[time];

    if (portrait) {
      W = 360;
      H = 640;
    } else {
      W = 640;
      H = 360;
    }
    DY = H - 360;
    const cx = portrait ? 180 : 490;
    const gy = 262 + DY;

    stopMotion();
    container.innerHTML = '';
    const add = (el) => {
      container.appendChild(el);
      return el;
    };

    // Bottom to top: sky, clouds, far terrain, near hill, pines, horses, birds, vignette.
    add(toCanvas(opaque(W, H, () => {
      drawSky();
      if (T.stars) drawStars();
      if (T.moon) drawMoon(Math.round(T.moon.fx * W), Math.round(T.moon.fy * H), T.moon.r);
      if (T.sun) drawSun(Math.round(T.sun.fx * W), Math.round(T.sun.fy * H), T.sun.r, T.sun);
    }), W, H));

    const clouds = add(toCanvas(doubleWidth(matte(W, H, drawClouds), W, H), 2 * W, H));
    clouds.classList.add('scene-clouds');

    add(toCanvas(matte(W, H, () => drawFrontA(cx, gy)), W, H));

    add(toCanvas(matte(W, H, drawFrontB), W, H));

    const pinesCanvas = add(document.createElement('canvas'));
    pinesCanvas.width = W;
    pinesCanvas.height = H;
    pinesCanvas.className = 'scene-layer';
    motion.pinesCtx = pinesCanvas.getContext('2d');
    // Closest foreground trees only. Their bases stay still while the tops bend.
    const planted = (list) => list.map(([fx, , h, w]) => [fx, (frontRidge(fx * W) + 3) / H, h, w]);
    motion.pines = buildPines(planted(portrait
      ? [
        [0.08, 0.95, 62, 22], [0.22, 0.97, 46, 16], [0.36, 0.99, 48, 16], [0.5, 0.97, 30, 11],
        [0.66, 0.99, 44, 15], [0.8, 0.95, 58, 20], [0.93, 0.98, 40, 14], [0.02, 0.99, 36, 12],
      ]
      : [
        [0.04, 0.9, 62, 22], [0.08, 0.95, 46, 16], [0.13, 0.92, 52, 18], [0.2, 0.97, 40, 14],
        [0.27, 0.93, 58, 20], [0.4, 0.98, 34, 12], [0.6, 0.97, 50, 18], [0.73, 0.99, 38, 14],
        [0.94, 0.9, 70, 24], [0.92, 0.95, 44, 16], [0.99, 0.97, 54, 18],
      ]));

    // A single bay horse on the hill.
    motion.horse = { frames: horseFramesFor('bay') };

    const birdsCanvas = add(document.createElement('canvas'));
    birdsCanvas.width = W;
    birdsCanvas.height = H;
    birdsCanvas.className = 'scene-layer';
    motion.birdsCtx = birdsCanvas.getContext('2d');
    motion.birds = T.birds
      ? birdFlock(portrait
        ? [[0.2, 0.3], [0.28, 0.27], [0.36, 0.31], [0.12, 0.24], [0.44, 0.28]]
        : [[0.31, 0.37], [0.34, 0.35], [0.37, 0.37], [0.4, 0.34], [0.14, 0.3], [0.22, 0.26], [0.47, 0.31], [0.55, 0.36], [0.06, 0.33]])
      : [];

    const vignette = add(document.createElement('div'));
    vignette.className = 'scene-vignette';

    layoutScene(container);
    startMotion();
    return time + (portrait ? '-portrait' : '-landscape');
  }

  // Small seeded noise tile used as a stone texture for the board squares.
  function makeTile(base, speck, seed) {
    const c = document.createElement('canvas');
    c.width = 16;
    c.height = 16;
    const g = c.getContext('2d');
    let s = seed;
    const rnd = () => {
      s = (s * 1103515245 + 12345) & 0x7fffffff;
      return s / 0x7fffffff;
    };
    g.fillStyle = base;
    g.fillRect(0, 0, 16, 16);
    for (let i = 0; i < 46; i++) {
      g.fillStyle = rnd() < 0.5 ? speck[0] : speck[1];
      g.fillRect(Math.floor(rnd() * 16), Math.floor(rnd() * 16), 1, 1);
    }
    g.fillStyle = 'rgba(0,0,0,0.12)';
    g.fillRect(0, 15, 16, 1);
    g.fillRect(15, 0, 1, 16);
    return c.toDataURL();
  }

  window.renderScene = drawScene;

  window.setupTheme = function () {
    const container = document.getElementById('scene');
    let shown = drawScene(container);

    // Redraw when the device rotates between portrait and landscape; otherwise just re-fit the layers.
    window.addEventListener('resize', () => {
      const portrait = window.innerHeight > window.innerWidth ? 'portrait' : 'landscape';
      if (!shown.endsWith(portrait)) shown = drawScene(container);
      else layoutScene(container);
    });

    const root = document.documentElement.style;
    root.setProperty('--tile-light', `url("${makeTile('#d4bf93', ['#bfa978', '#e6d6b0'], 11)}")`);
    root.setProperty('--tile-dark', `url("${makeTile('#7a6548', ['#65523a', '#938062'], 29)}")`);
  };
})();

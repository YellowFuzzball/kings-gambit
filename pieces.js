// Stone chess pieces, drawn as shaded pixel sprites at 48x48.
// Each piece is a silhouette plus a "detail" layer (grooves, gems, eyes).
// renderSprite() shades the silhouette from its edges, so highlights and
// shadows follow the shape, then the result is cached as a PNG data URL.
(function () {
  const N = 32; // sprite size in pixels
  const K = N / 48; // shapes are drawn on a 48-unit grid and scaled to N
  const SPRITE_DY = 1; // every sprite sits one pixel row lower

  // ---- drawing helpers (fill with the current fillStyle) ----
  function fillPath(g, build) {
    g.beginPath();
    build(g);
    g.fill();
  }
  function circ(g, x, y, r) {
    fillPath(g, (p) => p.arc(x, y, r, 0, Math.PI * 2));
  }
  function rr(g, x, y, w, h, r) {
    fillPath(g, (p) => {
      if (p.roundRect) p.roundRect(x, y, w, h, r);
      else p.rect(x, y, w, h);
    });
  }
  function poly(g, pts) {
    fillPath(g, (p) => {
      p.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) p.lineTo(pts[i][0], pts[i][1]);
      p.closePath();
    });
  }
  function stroke(g, pts, w) {
    g.lineWidth = w;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
    g.strokeStyle = '#fff';
    g.stroke();
  }

  // Common base: a stepped plinth under every piece.
  function plinth(g) {
    rr(g, 11, 37, 26, 5, 2);
    rr(g, 8, 41, 32, 4, 2);
  }

  const SHAPES = {
    P: {
      body(g) {
        circ(g, 24, 14, 8);
        rr(g, 15, 21, 18, 6, 2);
        poly(g, [[19, 26], [29, 26], [34, 38], [14, 38]]);
        plinth(g);
      },
      detail(g) {
        stroke(g, [[17, 28], [31, 28]], 1.2);
        circ(g, 20, 11, 1.4);
      },
    },
    R: {
      body(g) {
        rr(g, 13, 6, 6, 7, 1);
        rr(g, 21, 6, 6, 7, 1);
        rr(g, 29, 6, 6, 7, 1);
        rr(g, 12, 12, 24, 4, 1);
        rr(g, 15, 15, 18, 23, 1);
        plinth(g);
      },
      detail(g) {
        stroke(g, [[19, 19], [19, 33]], 1.2);
        stroke(g, [[24, 19], [24, 33]], 1.2);
        stroke(g, [[29, 19], [29, 33]], 1.2);
        g.fillStyle = '#fff';
        g.fillRect(22, 29, 4, 8);
      },
    },
    B: {
      body(g) {
        circ(g, 24, 2.5, 3);
        poly(g, [[24, 4], [33, 15], [29, 27], [19, 27], [15, 15]]);
        rr(g, 15, 24, 18, 4, 2);
        poly(g, [[18, 28], [30, 28], [36, 38], [12, 38]]);
        plinth(g);
      },
      detail(g) {
        stroke(g, [[21, 12], [27, 20]], 1.4);
        stroke(g, [[16, 30], [32, 30]], 1);
      },
    },
    N: {
      // Silhouette traced from the reference knight (see knight_mask.js).
      body(g) {
        // The traced knight is one pixel per cell, so map cells onto the N grid directly.
        g.setTransform(1, 0, 0, 1, 0, 0);
        KNIGHT_ROWS.forEach((row, y) => {
          for (let x = 0; x < row.length; x++) {
            if (y >= 45) continue; // stop at the same base line as the other pieces
            if (row[x] === '1') g.fillRect(Math.round(x * K), Math.round(y * K) + SPRITE_DY, 1, 1);
          }
        });
      },
      detail(g) {
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.fillRect(Math.round(20 * K) - 1, Math.round(15 * K) - 1 + SPRITE_DY, 2, 2); // eye
      },
    },
    Q: {
      body(g) {
        circ(g, 9, 12, 2.5);
        circ(g, 17, 7, 2.5);
        circ(g, 24, 4, 2.5);
        circ(g, 31, 7, 2.5);
        circ(g, 39, 12, 2.5);
        poly(g, [[8, 16], [12, 31], [36, 31], [40, 16], [31, 23], [24, 14], [17, 23]]);
        rr(g, 13, 29, 22, 4, 1);
        poly(g, [[15, 33], [33, 33], [36, 40], [12, 40]]);
        plinth(g);
      },
      detail(g) {
        circ(g, 24, 36, 1.6);
        stroke(g, [[15, 31], [33, 31]], 1);
      },
    },
    K: {
      body(g) {
        fillPath(g, (p) => {
          p.rect(22, 0, 4, 12);
        });
        rr(g, 17, 5, 14, 3, 1);
        rr(g, 14, 15, 20, 5, 1);
        poly(g, [[17, 20], [31, 20], [35, 40], [13, 40]]);
        plinth(g);
      },
      detail(g) {
        circ(g, 24, 28, 2);
        stroke(g, [[15, 22], [33, 22]], 1);
      },
    },
  };

  // Stone colour ramps, darkest to lightest.
  const RAMPS = {
    white: { ramp: ['#949ca8', '#b0b8c3', '#cbd2db', '#e2e7ee', '#f4f6f9'], outline: '#2a2e36' },
    black: { ramp: ['#1f2735', '#334055', '#4a5a72', '#63758f', '#7d8fab'], outline: '#06080c' },
  };

  function maskOf(drawFn) {
    const c = document.createElement('canvas');
    c.width = N;
    c.height = N;
    const g = c.getContext('2d');
    g.fillStyle = '#000';
    g.strokeStyle = '#000';
    g.setTransform(K, 0, 0, K, 0, SPRITE_DY);
    drawFn(g);
    return g.getImageData(0, 0, N, N).data;
  }

  function hash(x, y) {
    let h = (x * 374761393 + y * 668265263) >>> 0;
    h = (h ^ (h >>> 13)) * 1274126177;
    return ((h ^ (h >>> 16)) >>> 0) % 41;
  }

  function renderSprite(letter, colour) {
    const shape = SHAPES[letter];
    const { ramp, outline } = RAMPS[colour];
    const body = maskOf((g) => shape.body(g));
    // Mirror the body about the centre column so the silhouette is even on both sides.
    // The knight is a side-on profile, so it is left as drawn.
    if (letter.toUpperCase() !== 'N') {
      for (let y = 0; y < N; y++) {
        for (let x = 0; x < N / 2; x++) {
          const a = (y * N + x) * 4 + 3;
          const b = (y * N + (N - 1 - x)) * 4 + 3;
          const m = Math.max(body[a], body[b]);
          body[a] = m;
          body[b] = m;
        }
      }
    }
    const detail = maskOf((g) => shape.detail(g));

    const inside = (x, y) =>
      x >= 0 && y >= 0 && x < N && y < N && body[(y * N + x) * 4 + 3] > 127;
    const isDetail = (x, y) => detail[(y * N + x) * 4 + 3] > 127;

    const c = document.createElement('canvas');
    c.width = N;
    c.height = N;
    const out = c.getContext('2d');
    const img = out.createImageData(N, N);
    const d = img.data;

    const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
    const rampRGB = ramp.map(hex);
    const outRGB = hex(outline);

    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        if (!inside(x, y)) continue;
        const i = (y * N + x) * 4;
        let col;
        const edge = !inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1);
        if (edge) {
          col = outRGB;
        } else if (isDetail(x, y)) {
          col = rampRGB[0];
        } else {
          // Light from the top-left: lift near the top/left edge, drop near the bottom/right.
          let L = 2;
          if (!inside(x - 3, y) || !inside(x, y - 3)) L += 1;
          if (!inside(x - 1, y - 1)) L += 1;
          if (!inside(x + 3, y) || !inside(x, y + 3)) L -= 1;
          if (y > 36) L -= 1;
          // Faint stone grain so flat areas aren't dead.
          const hsh = hash(x, y);
          if (hsh === 0) L += 1;
          if (hsh === 1) L -= 1;
          L = Math.max(0, Math.min(4, L));
          col = rampRGB[L];
        }
        d[i] = col[0];
        d[i + 1] = col[1];
        d[i + 2] = col[2];
        d[i + 3] = 255;
      }
    }
    out.putImageData(img, 0, 0);
    return c.toDataURL('image/png');
  }

  // King: hand-drawn 17 x 29 pixel sprite. O outline, L light, M mid, D dark stone.
  // 24x29 King, cleaned from the reference sprite, drawn to match the queen's footprint.
  const KING_ROWS = [
    '..........OOOO..........',
    '..........OLLO..........',
    '.......OOOLLLLOOO.......',
    '.......OLLLLLLLLO.......',
    '.......OOOLLLLOOO.......',
    '..........OLLO..........',
    '..........OLLO..........',
    '.....OOOOOLLLLOOOOO.....',
    '...OOLLLLLLLLLLLLMMOO...',
    '..OLLLLLLLLLLLLLLMMMMO..',
    '.OLLLLLLLLLLLLLLLMMMMMO.',
    'OLLLLLLLLLLLLLLLLMMMMMMO',
    'OLLLLLLLLLLLLLLLLMMMMMMO',
    'OLLLLLLLLLLLLLLLLMMMMMMO',
    'OLLLLLLLLLLLLLLLLMMMMMMO',
    '.OLLLLLLLLLLLLLLLMMMMMO.',
    '..OLLLLLLLLLLLLLLMMMMO..',
    '...OLLLLLLLLLLLLLMMMO...',
    '....OLLLLLLLLLLLLMMO....',
    '....OLLLLLLLLLLLLMMO....',
    '....OOOOOOOOOOOOOOOO....',
    '..OOLLLLLLLLLLLLLMMMOO..',
    '..OLLLLLLLLLLLLLLMMMMO..',
    '..OOOOOOOOOOOOOOOOOOOO..',
    '..OLLLLLLLLLLLLLLMMMMO..',
    '.OLLLLLLLLLLLLLLLMMMMMO.',
    '.OLLLLLLLLLLLLLLLMMMMMO.',
    '.OLLLLLLLLLLLLLLLMMMMMO.',
    '.OOOOOOOOOOOOOOOOOOOOOO.',
  ];
  const KING_X0 = 4; // matches the queen's 24-pixel width
  const KING_Y0 = 2; // matches the queen's top and bottom rows, one row lower

  // Draws the King with the same stone shading and grain as the other pieces (light from the top-left).
  function renderPixelKing(colour) {
    const { ramp, outline } = RAMPS[colour];
    const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
    const rampRGB = ramp.map(hex);
    const outRGB = hex(outline);
    const cells = new Map();
    KING_ROWS.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) {
        if (row[x] !== '.') cells.set(`${KING_X0 + x},${KING_Y0 + y}`, row[x]);
      }
    });
    const inside = (x, y) => cells.has(`${x},${y}`);
    const c = document.createElement('canvas');
    c.width = N;
    c.height = N;
    const out = c.getContext('2d');
    const img = out.createImageData(N, N);
    const d = img.data;
    for (const [key, t] of cells) {
      const [x, y] = key.split(',').map(Number);
      const edge = !inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1);
      let col;
      if (edge || t === 'O') {
        col = outRGB;
      } else {
        let L = 2;
        if (!inside(x - 3, y) || !inside(x, y - 3)) L += 1;
        if (!inside(x - 1, y - 1)) L += 1;
        if (!inside(x + 3, y) || !inside(x, y + 3)) L -= 1;
        const hsh = hash(x, y);
        if (hsh === 0) L += 1;
        if (hsh === 1) L -= 1;
        L = Math.max(0, Math.min(4, L));
        col = rampRGB[L];
      }
      const i = (y * N + x) * 4;
      d[i] = col[0];
      d[i + 1] = col[1];
      d[i + 2] = col[2];
      d[i + 3] = 255;
    }
    out.putImageData(img, 0, 0);
    return c.toDataURL('image/png');
  }

  const cache = {};

  // Returns a PNG data URL for a piece letter (uppercase = white, lowercase = black).
  window.pieceUrl = function (letter) {
    const colour = letter === letter.toUpperCase() ? 'white' : 'black';
    const key = letter.toUpperCase() + colour;
    if (!cache[key]) cache[key] = letter.toUpperCase() === 'K' ? renderPixelKing(colour) : renderSprite(letter.toUpperCase(), colour);
    return cache[key];
  };

  window.pieceImgEl = function (letter) {
    const img = document.createElement('img');
    img.src = window.pieceUrl(letter);
    img.alt = letter;
    img.draggable = false;
    return img;
  };
})();

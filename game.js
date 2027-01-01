// Chess Daily: game logic. Board data and rules come from positions.json and rules.js.
(function () {
  const FILES = 'abcdefgh';
  const $ = (id) => document.getElementById(id);

  let today = [];
  let dayKey = '';
  let dayState = { results: [] };
  let current = null;   // { pos, board, sideWhite }
  let selected = null;  // selected square, e.g. "e2"
  let candidate = null; // uci of the move the user picked
  let locked = false;   // true once this position is finished
  let boardShown = 1;   // board number on screen; changes only when Next board is pressed
  let playBoardPx = null; // board width in the play view, used to size the results panel
  let timerId = null;
  let remaining = 0;

  // ---------- Helpers ----------

  // Days roll over at midnight Pacific time for every player, wherever they are.
  const DAY_ZONE = 'America/Los_Angeles';
  const dayFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: DAY_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
  function dateKey(d = new Date()) {
    return dayFormatter.format(d);
  }

  // Simple string hash so each date maps to a stable starting position.
  function hashStr(s) {
    let h = 2166136261;
    for (const c of s) {
      h ^= c.charCodeAt(0);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function pickToday(all, key) {
    // Boards published with a date for this day come first, ordered by slot.
    const dated = all.filter((p) => p.date === key).sort((a, b) => a.slot - b.slot);
    if (dated.length >= RULES.positionsPerDay) return dated.slice(0, RULES.positionsPerDay);
    // Otherwise fall back to the rotating pick for undated boards.
    const n = all.length;
    const k = Math.min(RULES.positionsPerDay, n);
    const start = hashStr(key) % n;
    const out = [];
    for (let i = 0; i < k; i++) out.push(all[(start + i) % n]);
    return out;
  }

  // Points from a win-% loss, using the rules in rules.js.
  // 100 only for a move that is exactly as good as the best. Floor (not round)
  // so a move even slightly worse than the best can't show 100.
  function pointsFor(loss) {
    if (loss <= 0) return 100;
    return Math.max(0, Math.floor(100 - RULES.pointsPerWinPercent * loss + 1e-9));
  }

  // Centipawns from the side to move's view, shown as pawns (e.g. +1.2).
  function evalText(cp) {
    if (Math.abs(cp) >= 9000) return cp > 0 ? 'mate for you' : 'mated';
    const v = cp / 100;
    return (v >= 0 ? '+' : '') + v.toFixed(1);
  }

  function parseFen(fen) {
    const [placement, active] = fen.split(' ');
    const board = {};
    placement.split('/').forEach((row, ri) => {
      let f = 0;
      for (const ch of row) {
        if (/\d/.test(ch)) {
          f += Number(ch);
        } else {
          board[FILES[f] + (8 - ri)] = ch;
          f++;
        }
      }
    });
    return { board, sideWhite: active === 'w' };
  }

  function isOwnPiece(piece, sideWhite) {
    return piece && (piece === piece.toUpperCase()) === sideWhite;
  }

  // Where a move ranks among all legal moves (ties share a rank).
  function rankOf(uci) {
    const moves = current.pos.moves;
    const m = moves.find((x) => x.uci === uci);
    const rank = 1 + moves.filter((x) => x.cp > m.cp).length;
    return { rank, total: moves.length, move: m };
  }

  // Play before FIRST_DAY is test play: it is never saved, streaked, badged or listed in history.
  function isLive(key) {
    return key >= FIRST_DAY;
  }

  function storageKey(key) {
    return `kingsgambit-v2:${key}`;
  }

  function loadDay(key) {
    try {
      const raw = localStorage.getItem(storageKey(key));
      return raw ? JSON.parse(raw) : { results: [] };
    } catch (e) {
      return { results: [] };
    }
  }

  function saveDay() {
    if (!isLive(dayKey)) return;
    localStorage.setItem(storageKey(dayKey), JSON.stringify(dayState));
  }

  // ---------- Rendering ----------

  // Size the board so the whole page fits the window without scrolling.
  // Start from the width-limited size, then shrink by any overflow in height.
  function fitBoard() {
    const root = document.documentElement;
    let size = Math.min(window.innerWidth - 40, 460);
    for (let i = 0; i < 4; i++) {
      root.style.setProperty('--board-size', size + 'px');
      const over = document.documentElement.scrollHeight - window.innerHeight;
      if (over <= 0) break;
      size = Math.max(200, size - over - 2);
    }
    root.style.setProperty('--board-size', size + 'px');
  }

  function legalTargets(sq) {
    const set = new Set();
    for (const m of current.pos.moves) {
      if (m.uci.slice(0, 2) === sq) set.add(m.uci.slice(2, 4));
    }
    return set;
  }

  // The board as it will look after the chosen move: the piece is shown on its new square.
  function displayBoard() {
    if (!candidate) return current.board;
    const from = candidate.slice(0, 2);
    const to = candidate.slice(2, 4);
    const b = { ...current.board };
    let piece = b[from];
    delete b[from];
    // Castling also moves the rook.
    if (piece.toLowerCase() === 'k' && Math.abs(FILES.indexOf(from[0]) - FILES.indexOf(to[0])) === 2) {
      const rookFrom = (to[0] === 'g' ? 'h' : 'a') + to[1];
      const rookTo = (to[0] === 'g' ? 'f' : 'd') + to[1];
      b[rookTo] = b[rookFrom];
      delete b[rookFrom];
    }
    // En passant removes the pawn beside the moving pawn.
    if (piece.toLowerCase() === 'p' && from[0] !== to[0] && !b[to]) {
      delete b[to[0] + from[1]];
    }
    // Promotion shows the chosen piece (queen by default).
    if (candidate.length === 5) {
      const promo = candidate[4];
      piece = piece === piece.toUpperCase() ? promo.toUpperCase() : promo;
    }
    b[to] = piece;
    return b;
  }

  function renderBoard(opts = {}) {
    const board = displayBoard();
    const sideWhite = current.sideWhite;
    const boardEl = $('board');
    boardEl.innerHTML = '';
    const targets = selected ? legalTargets(selected) : new Set();
    // The move the opponent just played into this position, shown subtly.
    const prevMove = current && current.pos.last_move;

    // Show the board from the side to move: White's view, or flipped for Black.
    const ranks = sideWhite ? [8, 7, 6, 5, 4, 3, 2, 1] : [1, 2, 3, 4, 5, 6, 7, 8];
    const fileOrder = sideWhite ? [0, 1, 2, 3, 4, 5, 6, 7] : [7, 6, 5, 4, 3, 2, 1, 0];

    for (const rank of ranks) {
      for (const f of fileOrder) {
        const sq = FILES[f] + rank;
        const div = document.createElement('div');
        div.className = 'sq ' + ((f + rank) % 2 === 1 ? 'light' : 'dark');
        div.dataset.sq = sq;
        if (sq === selected) div.classList.add('selected');
        if (!locked && candidate && (sq === candidate.slice(0, 2) || sq === candidate.slice(2, 4))) {
          div.classList.add('picked');
        }
        if (prevMove && (prevMove.slice(0, 2) === sq || prevMove.slice(2, 4) === sq)) {
          div.classList.add('prev');
        }
        if (opts.from === sq) div.classList.add('from');
        if (opts.to === sq) div.classList.add('to');
        if (targets.has(sq)) div.classList.add('target');
        if (drag && drag.active && drag.from === sq) div.classList.add('dragsrc');

        const piece = board[sq];
        if (piece) {
          const span = document.createElement('span');
          span.className = 'piece ' + (piece === piece.toUpperCase() ? 'white' : 'black');
          span.appendChild(pieceImgEl(piece));
          div.appendChild(span);
        }

        // Edge labels: file letters along the bottom rank, rank numbers down the left file.
        if (rank === ranks[7]) {
          const c = document.createElement('span');
          c.className = 'coord file';
          c.textContent = FILES[f];
          div.appendChild(c);
        }
        if (f === fileOrder[0]) {
          const c = document.createElement('span');
          c.className = 'coord rank';
          c.textContent = String(rank);
          div.appendChild(c);
        }
        boardEl.appendChild(div);
      }
    }
  }

  // Shows text in the board box, keeping the box as wide as "Board 5/5" so the
  // hyphen on the start screen does not shrink it.
  function setProgress(text) {
    const el = $('progress');
    const n = today.length;
    el.style.minWidth = '';
    el.textContent = `Board ${n}/${n}`;
    el.style.boxSizing = 'border-box';
    el.style.minWidth = `${el.getBoundingClientRect().width}px`;
    el.textContent = text;
  }

  function renderHeader() {
    const total = today.length;
    setProgress(`Board ${boardShown}/${total}`);
    const score = dayState.results.reduce((s, r) => s + r.points, 0);
    $('score').textContent = `Score ${score}`;
    $('dateLabel').textContent = dayKey;
    // Once the move is locked in, the turn box shows the move that was played.
    const mine = locked ? dayState.results[boardShown - 1] : null;
    $('turn').textContent = mine && mine.uci
      ? `You: ${mine.san}`
      : `${current.sideWhite ? 'White' : 'Black'} to move`;
  }

  function renderTimer() {
    const m = Math.floor(remaining / 60);
    const s = String(remaining % 60).padStart(2, '0');
    const el = $('timer');
    el.querySelector('.timer-text').textContent = `${m}:${s}`;
    // Bar shrinks with the time left. Colour: green at full, yellow at half, red at empty.
    const f = Math.max(0, Math.min(1, remaining / RULES.secondsPerMove));
    const fill = el.querySelector('.timer-fill');
    fill.style.width = `${f * 100}%`;
    const GREEN = [92, 201, 107];
    const YELLOW = [242, 201, 76];
    const RED = [224, 82, 63];
    const mixTo = (a, b, k) => a.map((v, i) => Math.round(v + (b[i] - v) * k));
    const c = f >= 0.5 ? mixTo(YELLOW, GREEN, (f - 0.5) / 0.5) : mixTo(RED, YELLOW, f / 0.5);
    fill.style.background = `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
    // Flash only while the clock runs; once a move is locked, show the time frozen.
    el.classList.toggle('urgent', remaining <= 10 && !locked);
  }

  function sanFor(uci) {
    const m = current.pos.moves.find((x) => x.uci === uci);
    return m ? m.san : uci;
  }

  function renderControls() {
    const lockBtn = $('lockBtn');
    lockBtn.disabled = !candidate || locked;
    lockBtn.style.display = locked ? 'none' : '';
    const undoBtn = $('undoBtn');
    undoBtn.disabled = !candidate || locked;
    undoBtn.style.display = locked ? 'none' : '';
    $('feedback').hidden = !locked;
  }

  function renderPlay() {
    $('summary').hidden = true;
    $('play').hidden = false;
    renderHeader();
    renderBoard();
    renderTimer();
    renderControls();
    $('pickedMove').hidden = false;
    document.querySelector('.actions').hidden = false;
    $('pickedMove').textContent = candidate
      ? `Your move: ${sanFor(candidate)}`
      : 'Tap a piece, then a square.';
    fitBoard();
    playBoardPx = Math.round($('board').getBoundingClientRect().width) || null;
    setFrameWidth();
  }

  function renderFeedback(result) {
    const moves = current.pos.moves;
    $('feedbackHeading').textContent = result.uci
      ? `${result.points} points`
      : '0 points';

    // Win chance is the stat the score is built on, so the explanation walks through it.
    const best = moves[0];
    if (result.uci) {
      const r = rankOf(result.uci);
      $('feedbackHeading').textContent = `${result.points} points · #${r.rank} of ${r.total}`;
      $('winLine').textContent =
        `Your move: ${r.move.win.toFixed(1)}% · Best: ${best.win.toFixed(1)}%`;
    } else {
      $('feedbackHeading').textContent = '0 points · Out of time';
      $('winLine').textContent = '';
    }

    // The results box replaces the picked-move hint, so hide the hint to keep the gap even.
    $('pickedMove').hidden = true;
    document.querySelector('.actions').hidden = true;

    const list = $('topMoves');
    list.innerHTML = '';
    moves.slice(0, 6).forEach((m) => {
      // Ties share a rank, so two moves with the same score are both #1.
      const rank = 1 + moves.filter((x) => x.cp > m.cp).length;
      const li = document.createElement('li');
      li.innerHTML =
        `<span class="mv">#${rank} ${m.san}</span>` +
        `<span class="ev">${m.win.toFixed(1)}%</span>` +
        `<span class="pt">${pointsFor(m.loss)}</span>`;
      if (m.uci === result.uci) li.classList.add('yours');
      list.appendChild(li);
    });

    const isLast = dayState.results.length >= today.length;
    $('nextBtn').textContent = isLast ? 'See summary' : 'Next board';
    $('nextBtn').hidden = false;
    fitBoard();
  }

  // The header and results panel share one width: the full-size board's width.
  // All boxes share one outer width: the board plus its panel padding, but never
  // narrower than the date/board/score row needs (about 460px).
  function setFrameWidth() {
    const wrap = document.querySelector('.wrap');
    const maxOuter = wrap ? wrap.clientWidth - 28 : window.innerWidth - 28;
    const fromBoard = playBoardPx ? playBoardPx + 28 : 0;
    const px = Math.min(maxOuter, Math.max(fromBoard, 460));
    document.documentElement.style.setProperty('--frame-width', px + 'px');
  }

  // Chess Daily number: the day the game first went live is Day 1.
  const FIRST_DAY = '2027-01-01'; // day 1
  const MEDALS = ['🥇', '🥈', '🥉'];
  const KEYCAPS = ['', '', '', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣', '🔟'];

  function dayNumber(key) {
    const ms = Date.parse(key + 'T00:00:00') - Date.parse(FIRST_DAY + 'T00:00:00');
    return Math.round(ms / 86400000) + 1;
  }

  // Rank 1-3 are medals, 4-10 keycaps, anything lower is down-arrow.
  function rankEmoji(rank) {
    if (rank <= 3) return MEDALS[rank - 1];
    if (rank <= 10) return KEYCAPS[rank - 1];
    return '⬇️';
  }

  // Shareable text: a header line, then one line per board in the form "EMOJI of X · X points".
  function resultsText() {
    const total = dayState.results.reduce((s, r) => s + r.points, 0);
    const header = `King's Gambit ${dayNumber(dayKey)}: ${total}/${today.length * 100}`;
    const lines = dayState.results.map((r, i) => {
      const moves = today[i].moves;
      const m = r.uci ? moves.find((x) => x.uci === r.uci) : null;
      if (!m) return `❌ of ${moves.length} · ${r.points} points`;
      const rank = 1 + moves.filter((x) => x.cp > m.cp).length;
      return `${rankEmoji(rank)} of ${moves.length} · ${r.points} points`;
    });
    return [header, '', ...lines].join('\n');
  }

  // Uses the Clipboard API where the page is a secure context, otherwise falls back
  // to a hidden text box (plain http on a LAN address, such as a phone, is not secure).
  async function copyResults() {
    const text = resultsText();
    let ok = false;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        ok = true;
      }
    } catch (e) {
      ok = false;
    }
    if (!ok) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, text.length);
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      ta.remove();
    }
    const btn = $('copyBtn');
    btn.textContent = ok ? 'Copied!' : 'Copy failed';
    setTimeout(() => { btn.textContent = 'Copy results'; }, 1500);
  }

  // Small checkerboard icon for the board preview button.
  const BOARD_ICON =
    '<svg viewBox="0 0 12 12" aria-hidden="true" shape-rendering="crispEdges">' +
    '<rect width="12" height="12" fill="#5a3e2b"/>' +
    '<path d="M0 0h6v6H0zM6 6h6v6H6z" fill="#e8d3a6"/></svg>';

  // Shows the position a board was played from, with the player's move highlighted.
  function showBoard(i) {
    const pos = today[i];
    const r = dayState.results[i];
    const { board, sideWhite } = parseFen(pos.fen);
    const best = pos.moves[0];
    $('boardModalTitle').textContent = `Board ${i + 1} (best move ${best.san})`;
    const el = $('boardModalBoard');
    el.innerHTML = '';
    // The position as it was shown, with the opponent's previous move highlighted.
    const prevMove = pos.last_move;
    const ranks = sideWhite ? [8, 7, 6, 5, 4, 3, 2, 1] : [1, 2, 3, 4, 5, 6, 7, 8];
    const fileOrder = sideWhite ? [0, 1, 2, 3, 4, 5, 6, 7] : [7, 6, 5, 4, 3, 2, 1, 0];
    for (const rank of ranks) {
      for (const f of fileOrder) {
        const sq = FILES[f] + rank;
        const div = document.createElement('div');
        div.className = 'sq ' + ((f + rank) % 2 === 1 ? 'light' : 'dark');
        if (prevMove && (prevMove.slice(0, 2) === sq || prevMove.slice(2, 4) === sq)) {
          div.classList.add('prev');
        }
        const piece = board[sq];
        if (piece) {
          const span = document.createElement('span');
          span.className = 'piece ' + (piece === piece.toUpperCase() ? 'white' : 'black');
          span.appendChild(pieceImgEl(piece));
          div.appendChild(span);
        }
        // Edge labels: file letters along the bottom rank, rank numbers down the left file.
        if (rank === ranks[7]) {
          const c = document.createElement('span');
          c.className = 'coord file';
          c.textContent = FILES[f];
          div.appendChild(c);
        }
        if (f === fileOrder[0]) {
          const c = document.createElement('span');
          c.className = 'coord rank';
          c.textContent = String(rank);
          div.appendChild(c);
        }
        el.appendChild(div);
      }
    }
    // A subtle arrow from the square the player moved from to the square they moved to.
    // The tip lands on the centre of the destination square. Knight moves run as an L.
    if (r.uci) {
      const from = r.uci.slice(0, 2), to = r.uci.slice(2, 4);
      const cx = (sq) => fileOrder.indexOf(FILES.indexOf(sq[0])) + 0.5;
      const cy = (sq) => ranks.indexOf(Number(sq[1])) + 0.5;
      const x1 = cx(from), y1 = cy(from), x2 = cx(to), y2 = cy(to);
      const dx = Math.abs(x2 - x1), dy = Math.abs(y2 - y1);
      const pts = [[x1, y1]];
      if ((dx === 1 && dy === 2) || (dx === 2 && dy === 1)) {
        // Two squares along the long side first, then one square across.
        pts.push(dx === 2 ? [x2, y1] : [x1, y2]);
      }
      pts.push([x2, y2]);
      // The head points along the last leg, so take its direction.
      const [ax, ay] = pts[pts.length - 2];
      const seg = Math.hypot(x2 - ax, y2 - ay);
      const ux = (x2 - ax) / seg, uy = (y2 - ay) / seg;
      const headLen = 0.32, halfW = 0.2;
      const bx = x2 - ux * headLen, by = y2 - uy * headLen;
      const shaft = pts.slice(0, -1).map((p) => p.join(',')).concat([`${bx},${by}`]).join(' ');
      const head = [
        `${x2},${y2}`,
        `${bx - uy * halfW},${by + ux * halfW}`,
        `${bx + uy * halfW},${by - ux * halfW}`,
      ].join(' ');
      el.insertAdjacentHTML('beforeend',
        '<svg class="move-arrow" viewBox="0 0 8 8" preserveAspectRatio="none" aria-hidden="true">' +
        `<polyline points="${shaft}"/>` +
        `<polygon points="${head}"/></svg>`);
    }
    $('boardModalText').textContent = r.uci
      ? `You played ${r.san} for ${r.points} points.`
      : `You ran out of time for ${r.points} points.`;
    $('boardModalBackdrop').hidden = false;
  }

  // On phones, grow the summary text until the widest row fills the box, edge to edge.
  // Keeps the results table centred inside its panel.
  // Desktop: the normal 10px table, with the panel widened just enough to hold it.
  // Phone (or a desktop too narrow for that): the table shrinks to fit the panel.
  function fitSummaryText() {
    const table = $('summaryList');
    const box = $('summary');
    const wrap = document.querySelector('.wrap');
    const wrapW = (wrap ? wrap.clientWidth : window.innerWidth) - 28;
    table.style.fontSize = '';
    box.style.width = '';
    const cs = getComputedStyle(box);
    const padX = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
    if (window.innerWidth > 480) {
      table.style.fontSize = '10px';
      const need = table.getBoundingClientRect().width + padX + 8;
      if (need <= wrapW) {
        if (need > box.clientWidth) box.style.width = need + 'px';
        return;
      }
    }
    const avail = box.clientWidth - padX - 4;
    const fits = (px) => {
      table.style.fontSize = px + 'px';
      return table.getBoundingClientRect().width <= avail;
    };
    let size = 7.5;
    while (size > 5 && !fits(size)) size -= 0.25;
    while (size < 14 && fits(size + 0.25)) size += 0.25;
    table.style.fontSize = size + 'px';
  }

  function renderSummary() {
    setFrameWidth();
    $('start').hidden = true;
    $('play').hidden = true;
    $('summary').hidden = false;
    const total = dayState.results.reduce((s, r) => s + r.points, 0);
    const max = today.length * 100;
    // Keep the header filled in on the results screen too.
    $('dateLabel').textContent = dayKey;
    $('progress').textContent = 'Summary';
    $('score').textContent = `Score ${total}`;
    $('finalScore').textContent = `${total} / ${max}`;
    checkBadges();
    // One row per board: "move: #rank/total · loss vs best · points".
    // Dots sit in their own centred column so they line up down the list.
    const table = $('summaryList');
    table.innerHTML = '';
    dayState.results.forEach((r, i) => {
      const row = document.createElement('tr');
      const moves = today[i].moves;
      const m = r.uci ? moves.find((x) => x.uci === r.uci) : null;
      let cells;
      if (m) {
        const lost = Math.max(0, moves[0].win - m.win);
        const rank = 1 + moves.filter((x) => x.cp > m.cp).length;
        const sign = lost > 0 ? '-' : '';
        cells = [`${r.san}`, `#${rank}/${moves.length}`, `${sign}${lost.toFixed(1)}% vs best`, `${r.points}`];
      } else {
        cells = ['', '', '', '0'];
      }
      const iconTd = document.createElement('td');
      iconTd.className = 'icon';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pos-btn';
      btn.setAttribute('aria-label', `Show board ${i + 1}`);
      btn.innerHTML = BOARD_ICON;
      btn.addEventListener('click', () => showBoard(i));
      iconTd.appendChild(btn);
      row.appendChild(iconTd);

      const parts = [];
      cells.forEach((text, c) => {
        if (c > 0) parts.push(['dot', '·']);
        parts.push([['move', 'rank', 'loss', 'pts'][c], text]);
      });
      parts.forEach(([cls, text]) => {
        const td = document.createElement('td');
        td.className = cls;
        td.textContent = text;
        row.appendChild(td);
      });
      table.appendChild(row);
    });
    fitSummaryText();
  }

  // ---------- Interaction ----------

  function undoMove() {
    if (!candidate || locked) return;
    candidate = null;
    selected = null;
    renderPlay();
  }

  function onSquare(sq) {
    if (locked) return;
    // With a move chosen, tapping another legal destination changes the move;
    // tapping anything else takes the move back first.
    if (candidate) {
      const from = candidate.slice(0, 2);
      const to = candidate.slice(2, 4);
      if (sq !== to && legalTargets(from).has(sq)) {
        setCandidate(from, sq);
        renderPlay();
        return;
      }
      candidate = null;
    }
    const piece = current.board[sq];
    if (isOwnPiece(piece, current.sideWhite)) {
      selected = sq;
      candidate = null;
      renderPlay();
      return;
    }
    if (selected && legalTargets(selected).has(sq)) {
      setCandidate(selected, sq);
      renderPlay();
      return;
    }
    selected = null;
    renderPlay();
  }

  function setCandidate(from, to) {
    const matches = current.pos.moves.filter(
      (m) => m.uci.slice(0, 2) === from && m.uci.slice(2, 4) === to
    );
    // Promotions appear as several moves; prefer the queen.
    const pick = matches.find((m) => m.uci.length === 5 && m.uci[4] === 'q') || matches[0];
    candidate = pick.uci;
    selected = null;
  }

  // ---------- Drag and drop ----------
  // A press on a piece starts a drag once the pointer moves a few pixels.
  // A press without movement counts as a tap and behaves like click-to-select.
  let drag = null;   // { from, x, y, active }
  let ghost = null;  // floating copy of the dragged piece

  function onBoardDown(e) {
    if (locked || e.button > 0) return;
    const sqEl = e.target.closest('.sq');
    if (!sqEl) return;
    let from = sqEl.dataset.sq;
    // Picking up the moved piece takes the move back, so it can be moved again.
    if (candidate && from === candidate.slice(2, 4)) {
      from = candidate.slice(0, 2);
      candidate = null;
      renderPlay();
    }
    drag = { from, x: e.clientX, y: e.clientY, active: false };
    window.addEventListener('pointermove', onDragMove);
    window.addEventListener('pointerup', onDragUp);
    window.addEventListener('pointercancel', onDragCancel);
  }

  function endDragListeners() {
    window.removeEventListener('pointermove', onDragMove);
    window.removeEventListener('pointerup', onDragUp);
    window.removeEventListener('pointercancel', onDragCancel);
  }

  function onDragMove(e) {
    if (!drag) return;
    if (!drag.active) {
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
      if (!isOwnPiece(current.board[drag.from], current.sideWhite)) return;
      drag.active = true;
      selected = drag.from;
      candidate = null;
      startGhost(drag.from);
      renderPlay();
    }
    if (ghost) {
      ghost.style.left = e.clientX + 'px';
      ghost.style.top = e.clientY + 'px';
    }
  }

  function startGhost(sq) {
    const cell = $('board').getBoundingClientRect().width / 8;
    ghost = document.createElement('img');
    ghost.src = pieceUrl(current.board[sq]);
    ghost.className = 'drag-ghost';
    ghost.style.width = ghost.style.height = Math.round(cell * 0.92) + 'px';
    document.body.appendChild(ghost);
  }

  function stopGhost() {
    if (ghost) ghost.remove();
    ghost = null;
  }

  function onDragUp(e) {
    const d = drag;
    drag = null;
    endDragListeners();
    if (!d) return;
    if (!d.active) {
      onSquare(d.from); // a tap
      return;
    }
    stopGhost();
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const target = el && el.closest('.sq');
    const dest = target ? target.dataset.sq : null;
    if (dest && dest !== d.from && legalTargets(d.from).has(dest)) {
      setCandidate(d.from, dest);
    } else {
      selected = null;
    }
    renderPlay();
  }

  function onDragCancel() {
    drag = null;
    endDragListeners();
    stopGhost();
    selected = null;
    renderPlay();
  }

  function lockMove() {
    if (!candidate || locked) return;
    finishPosition(candidate);
  }

  function finishPosition(uci) {
    if (locked) return;
    clearInterval(timerId);
    locked = true;

    let result;
    if (uci) {
      const m = current.pos.moves.find((x) => x.uci === uci);
      result = { uci, san: m.san, cp: m.cp, loss: m.loss, points: pointsFor(m.loss) };
    } else {
      result = { uci: null, san: null, cp: null, loss: null, points: 0 };
    }

    const secs = dayState.startedAt ? Math.round((Date.now() - dayState.startedAt) / 1000) : null;
    dayState.results.push({ uci: result.uci, san: result.san, points: result.points, secs: uci ? secs : null });
    dayState.startedAt = null;
    saveDay();

    const parsed = uci ? { from: uci.slice(0, 2), to: uci.slice(2, 4) } : {};
    renderBoard(parsed);
    renderHeader();
    renderTimer();
    renderControls();
    renderFeedback(result);
  }

  function nextPosition() {
    if (dayState.results.length >= today.length) {
      renderSummary();
      return;
    }
    startPosition(dayState.results.length);
  }

  // Time left is computed from the saved start time, so reloads don't reset it.
  function tickTimer() {
    if (locked) return;
    const elapsed = Math.floor((Date.now() - dayState.startedAt) / 1000);
    remaining = Math.max(0, RULES.secondsPerMove - elapsed);
    renderTimer();
    // Time up: whatever move is currently chosen counts, as if locked in.
    if (remaining <= 0) finishPosition(candidate);
  }

  function startPosition(index) {
    const pos = today[index];
    const { board, sideWhite } = parseFen(pos.fen);
    current = { pos, board, sideWhite };
    boardShown = index + 1;
    selected = null;
    candidate = null;
    locked = false;
    $('feedback').hidden = true;
    $('nextBtn').hidden = true;

    // Record when this position started, so a reload resumes the same clock.
    if (dayState.startedIndex !== index || !dayState.startedAt) {
      dayState.startedIndex = index;
      dayState.startedAt = Date.now();
      saveDay();
    }
    renderPlay();
    clearInterval(timerId);
    tickTimer();
    if (!locked) timerId = setInterval(tickTimer, 1000);
  }

  // ---------- Startup ----------

  // ---------- Profile ----------
  // Username and stats live only in this browser's localStorage. Stats are
  // worked out from the saved day records each time the panel opens.
  const PROFILE_KEY = 'kingsgambit-v2:profile';

  function loadProfile() {
    try { return JSON.parse(localStorage.getItem(PROFILE_KEY)) || {}; } catch (e) { return {}; }
  }

  // Every saved day record, oldest first: { key, num, results }.
  function readDays() {
    const days = [];
    const prefix = 'kingsgambit-v2:';
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k.startsWith(prefix)) continue;
      const key = k.slice(prefix.length);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || !isLive(key)) continue;
      let day;
      try { day = JSON.parse(localStorage.getItem(k)); } catch (e) { continue; }
      days.push({ key, num: dayNumber(key), results: (day && day.results) || [] });
    }
    return days.sort((x, y) => x.num - y.num);
  }

  // Days where every board was answered, oldest first.
  function finishedDays(all) {
    return (all || readDays())
      .filter((d) => d.results.length >= RULES.positionsPerDay)
      .map((d) => ({ num: d.num, points: d.results.reduce((s, r) => s + r.points, 0) }));
  }

  // Totals across every board that got a move. A perfect board is an exact best move (100 points).
  function boardStats(all) {
    let boards = 0;
    let perfect = 0;
    // Every board counts toward the total, including ones that timed out with no move.
    all.forEach((d) => d.results.forEach((r) => {
      boards++;
      if (r.points === 100) perfect++;
    }));
    return { boards, perfect, perfectPct: boards ? (perfect / boards) * 100 : 0 };
  }

  // The last `count` days ending today, with each day's points (0 when nothing was played).
  function recentDays(all, count = 14) {
    const byNum = new Map(all.map((d) => [d.num, d]));
    const todayNum = dayNumber(dateKey());
    const out = [];
    for (let n = todayNum - count + 1; n <= todayNum; n++) {
      const d = byNum.get(n);
      const points = d ? d.results.reduce((s, r) => s + r.points, 0) : 0;
      out.push({ num: n, points, played: !!d, complete: !!d && d.results.length >= RULES.positionsPerDay });
    }
    return out;
  }

  // Day-of-month for a day number, for the chart labels.
  function dayOfMonth(num) {
    return new Date(Date.parse(FIRST_DAY + 'T00:00:00') + (num - 1) * 86400000).getDate();
  }

  // Current streak must reach today, or yesterday if today isn't finished yet.
  function streaks(days) {
    if (!days.length) return { current: 0, longest: 0 };
    let longest = 1;
    let run = 1;
    for (let i = 1; i < days.length; i++) {
      run = days[i].num === days[i - 1].num + 1 ? run + 1 : 1;
      longest = Math.max(longest, run);
    }
    const todayNum = dayNumber(dateKey());
    const last = days[days.length - 1].num;
    let current = 0;
    if (last === todayNum || last === todayNum - 1) {
      current = 1;
      for (let i = days.length - 1; i > 0 && days[i].num === days[i - 1].num + 1; i--) current++;
    }
    return { current, longest };
  }

  // ---------- Badges ----------
  // One streak badge per milestone, each with its own piece. A badge counts as
  // earned once the longest streak reaches its day count, so it stays after a break.
  const STREAK_BADGES = [
    { id: 'streak1', days: 1, piece: 'P', name: 'Opening', hi: '#f0c79a', lo: '#8a5a2b' },
    { id: 'streak5', days: 5, piece: 'N', name: 'Development', hi: '#a9e3bb', lo: '#2f6b4a' },
    { id: 'streak10', days: 10, piece: 'B', name: 'Middlegame', hi: '#a9d3f5', lo: '#2a5a8c' },
    { id: 'streak20', days: 20, piece: 'R', name: 'Breakthrough', hi: '#a5e8e4', lo: '#1f6f6c' },
    { id: 'streak50', days: 50, piece: 'K', name: 'Endgame', hi: '#ffe59a', lo: '#9a6a10' },
    { id: 'streak100', days: 100, piece: 'Q', name: 'Checkmate', hi: '#f7b5d2', lo: '#8a2c5c' },
  ];

  // One streak badge tile: a coloured pixel burst with the piece sprite only.
  function badgeArt(badge, earned) {
    const el = document.createElement('div');
    el.className = 'badge-art' + (earned ? '' : ' locked');
    el.style.setProperty('--hi', badge.hi);
    el.style.setProperty('--lo', badge.lo);
    el.title = earned ? badge.name : `Locked: ${badge.days}-day streak`;
    el.appendChild(pieceImgEl(badge.piece));
    return el;
  }

  // The name and day count, in text big enough to read on a phone.
  function badgeCaption(badge, earned) {
    const el = document.createElement('div');
    el.className = 'badge-cap';
    const name = document.createElement('span');
    name.className = 'bc-name';
    name.textContent = earned ? badge.name : '???';
    const days = document.createElement('span');
    days.className = 'bc-days';
    days.textContent = badge.days === 1 ? '1 day' : `${badge.days} days`;
    el.append(name, days);
    return el;
  }

  // A streak badge with its caption, for the unlock popup.
  function badgeCell(badge, earned) {
    const cell = document.createElement('div');
    cell.className = 'badge-cell';
    cell.append(badgeArt(badge, earned), badgeCaption(badge, earned));
    return cell;
  }

  // ---------- Achievements ----------
  // Round tiles, kept apart from the square streak badges.
  const ACHIEVEMENTS = [
    { id: 'ach-im', sigil: 'bronze', name: 'IM', note: '300 points in a day', hi: '#f2c99a', lo: '#7a4a22', earned: (s) => s.high >= 300 },
    { id: 'ach-gm', sigil: 'silver', name: 'GM', note: '400 points in a day', hi: '#f6f9fb', lo: '#6f7d8a', earned: (s) => s.high >= 400 },
    { id: 'ach-stockfish', sigil: 'gold', name: 'Stockfish', note: '450 points in a day', hi: '#ffe38a', lo: '#9a6a10', earned: (s) => s.high >= 450 },
    { id: 'ach-alien', sigil: 'diamond', name: 'Alien', note: '500 points in a day', hi: '#d9fbff', lo: '#2b7fa0', earned: (s) => s.high >= 500 },
    { id: 'ach-marathon', sigil: 'marathon', name: 'Marathon', note: '30 days completed', hi: '#f4f4f4', lo: '#4a4a4a', earned: (s) => s.finished >= 30 },
    { id: 'ach-centurion', sigil: 'centurion', name: 'Centurion', note: '100 days completed', hi: '#f0e2b6', lo: '#7a6428', earned: (s) => s.finished >= 100 },
    { id: 'ach-speed', sigil: 'oni', name: 'Speed Demon', note: 'Every board within 10 seconds', hi: '#ffb3a8', lo: '#8c1d1a', earned: (s) => s.speed >= 1 },
    { id: 'ach-brilliant', sigil: 'brilliant', name: 'Brilliant', note: 'Find a best move', hi: '#4fd6c8', lo: '#17857b', earned: (s) => s.perfect >= 1 },
  ];

  // An achievement tile: a coloured round tile with a pixel sparkle. Text sits underneath.
  function achArt(a, earned) {
    const el = document.createElement('div');
    el.className = 'ach-art' + (earned ? '' : ' locked');
    el.style.setProperty('--hi', a.hi);
    el.style.setProperty('--lo', a.lo);
    el.title = earned ? a.name : 'Locked';
    el.appendChild(sigilEl(a.sigil));
    return el;
  }

  // Pixel fish for the Stockfish sigil: a 24x14 grid drawn as crisp square pixels, facing right.

  // The sigil drawn inside an achievement tile.
  // Pixel-art shields for the achievements: the reference shape (straight sides, pointed base,
  // metal rim, cross bars and a gem), tinted per tier, drawn on an 18 x 24 grid.
  const SHIELD_PALETTE = {
    bronze:  { rim: '#b87333', rimLight: '#e0a36a', field: '#5c4033', seam: '#3a2a22', bar: '#c98a4b', gemRing: '#ffc107', gemCore: '#e8232b' },
    silver:  { rim: '#8fa3b3', rimLight: '#d6e2ea', field: '#4a5560', seam: '#2c343c', bar: '#b7c4cf', gemRing: '#ffc107', gemCore: '#e8232b' },
    gold:    { rim: '#d9a521', rimLight: '#fff1a8', field: '#5a4215', seam: '#3a2a0c', bar: '#f2c230', gemRing: '#fff1a8', gemCore: '#e8232b' },
    diamond: { rim: '#4fb8d8', rimLight: '#e8ffff', field: '#1f3a5c', seam: '#122439', bar: '#9be7f7', gemRing: '#7fe0f2', gemCore: '#ffffff' },
  };
  const OUTLINE = '#15100c';

  // Builds an SVG of coloured pixels, merging neighbouring cells of one colour into runs.
  function pixelSvg(W, H, colourAt, label) {
    const rects = [];
    for (let y = 0; y < H; y++) {
      let run = null;
      for (let x = 0; x <= W; x++) {
        const c = x < W ? colourAt(x, y) : null;
        if (run && c !== run.c) { rects.push(`<rect x="${run.x}" y="${y}" width="${x - run.x}" height="1" fill="${run.c}"/>`); run = null; }
        if (c && !run) run = { x, c };
      }
    }
    return `<svg class="${label}" viewBox="0 0 ${W} ${H}" aria-hidden="true" shape-rendering="crispEdges">${rects.join('')}</svg>`;
  }

  function shieldSvg(kind) {
    const pal = SHIELD_PALETTE[kind];
    const W = 18, H = 24, CX = 9;
    const halfWidth = (y) => (y < 4 ? [1, 2.5, 4, 6][y] : y <= 14 ? 8 : 0.5 + 7.5 * Math.sqrt(Math.max(0, 1 - ((y - 14) / 9) ** 2)));
    const inside = (x, y) => x >= 0 && y >= 0 && x < W && y < H && Math.abs(x + 0.5 - CX) <= halfWidth(y);
    const edge = (x, y) => inside(x, y) && (!inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1));
    const nearEdge = (x, y) => {
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (!inside(x + dx, y + dy)) return true;
      return false;
    };
    const colour = (x, y) => {
      if (!inside(x, y)) return null;
      if (edge(x, y)) return OUTLINE;
      const inGem = x >= 7 && x <= 10 && y >= 12 && y <= 15;
      if (inGem) return x >= 8 && x <= 9 && y >= 13 && y <= 14 ? pal.gemCore : pal.gemRing;
      if ((x === 8 || x === 9) || (y === 13 || y === 14)) return pal.bar;
      if (nearEdge(x, y)) return x <= 2 || y <= 2 ? pal.rimLight : pal.rim;
      if (x === 4 || x === 13) return pal.seam;
      return pal.field;
    };
    return pixelSvg(W, H, colour, 'shield');
  }

  // The !! for Brilliant: two chunky exclamation marks with a dark pixel outline.
  function brilliantSvg() {
    const W = 13, H = 15;
    const bar = (x, y) => (x >= 2 && x <= 4 || x >= 8 && x <= 10) && ((y >= 1 && y <= 9) || (y >= 11 && y <= 13));
    const colour = (x, y) => {
      if (bar(x, y)) return x === 2 || x === 8 ? '#dff5f2' : '#ffffff';
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (bar(x + dx, y + dy)) return '#0d4f48';
      return null;
    };
    return pixelSvg(W, H, colour, 'brilliant');
  }

  function sigilEl(kind) {
    const wrap = document.createElement('div');
    wrap.className = 'sigil sigil-' + kind;
    if (SHIELD_PALETTE[kind]) {
      wrap.innerHTML = shieldSvg(kind);
    } else if (kind === 'brilliant') {
      wrap.innerHTML = brilliantSvg();
    } else if (kind === 'marathon') {
      wrap.innerHTML = flagSvg();
    } else if (PIXEL_ART[kind]) {
      wrap.innerHTML = PIXEL_ART[kind]();
    }
    return wrap;
  }

  // Draws a pixel icon on a W x H grid. paint(x, y) returns a colour or null; any filled
  // pixel next to an empty one gets a dark outline, so every icon reads as a sticker.
  function drawIcon(W, H, paint, label) {
    const OUT = '#15100c';
    const filled = (x, y) => x >= 0 && y >= 0 && x < W && y < H && paint(x, y) !== null;
    return pixelSvg(W, H, (x, y) => {
      const c = paint(x, y);
      if (c === null) return null;
      if (!filled(x - 1, y) || !filled(x + 1, y) || !filled(x, y - 1) || !filled(x, y + 1)) return OUT;
      return c;
    }, label);
  }

  // Oni mask: a red face with black curled horns, gold rings, swirl brows, glowing eyes and fangs.
  function oniSvg() {
    const W = 24, H = 24, C = 12;
    const horn = (ax, py) => {
      for (let i = 0; i <= 40; i++) {
        const t = i / 40;
        const cx = 4.5 + 6.5 * t, cy = 8.5 - 8 * Math.pow(t, 0.7), r = 2.2 * (1 - 0.55 * t);
        if (Math.hypot(ax - cx, py - cy) <= r) return ax < cx - 0.4 ? '#3a3a3a' : '#111111';
      }
      return null;
    };
    const paint = (x, y) => {
      const py = y + 0.5, ax = Math.abs(x + 0.5 - C);
      // long fangs hanging from the mouth corners
      if (py >= 15 && py <= 22 && ax >= 4.4 + (py - 15) * 0.05 && ax <= 6.9 - (py - 15) * 0.28) return '#f4f4f4';
      // open, snarling mouth with teeth top and bottom
      if (py >= 16.5 && py <= 20.5 && ax <= 5.8) {
        if (py < 17.6 || py > 19.4) return Math.floor(ax) % 2 === 0 ? '#f4f4f4' : '#5a0d0d';
        return '#120404';
      }
      // narrow, glaring eyes with a yellow glint
      if (ax >= 1.8 && ax <= 6.4) {
        const yc = 12.2 + (ax - 1.8) * 0.3;
        if (Math.abs(py - yc) <= 1.05) return (ax > 3.6 && ax < 4.4 && Math.abs(py - yc) < 0.5) ? '#ffd23f' : '#0d0606';
      }
      // swirl patterns on the brow
      for (const cx of [3.6, 8.4]) {
        const d = Math.hypot(ax - cx, py - 10.4);
        if (d > 1.2 && d <= 2.0) return '#6e1412';
      }
      // gold trim along the brow ridge
      if (py >= 8.6 && py <= 9.3 && ax <= 9.6) return '#d4a94a';
      // nose ridge with a dark centre
      if (ax <= 2.4 && py >= 14 && py <= 15.6) return ax <= 0.9 ? '#a82020' : '#7a1714';
      if (ax <= 1.5 && py >= 15.6 && py <= 19.5) return '#7a1714';
      // swirl on the chin
      if (py >= 21 && py <= 23.5 && ax <= 5) {
        if (Math.hypot(ax - 2.5, py - 22.2) <= 1.4) return '#6e1412';
      }
      // gold rings at the horn bases
      const ring = Math.hypot((ax - 6) / 2, (py - 8) / 1.6);
      if (ring >= 0.75 && ring <= 1.05 && py < 10) return '#c9a13b';
      // horns
      const hc = horn(ax, py);
      if (hc) return hc;
      // head: bright top, darker edges and jaw
      const edge = (ax / 9.4) ** 2 + ((py - 13.5) / 9.6) ** 2;
      if (edge <= 1 && py >= 4) {
        if (edge > 0.7) return '#7a1714';
        if (py < 8) return '#e0443a';
        if (py > 19) return '#a82020';
        return '#c8302a';
      }
      return null;
    };
    return drawIcon(W, H, paint, 'oni');
  }

  // Centurion: a bronze helmet with a red crest, a stern face, gold armour and a red skirt.
  function centurionSvg() {
    const W = 24, H = 28, C = 12;
    const paint = (x, y) => {
      const py = y + 0.5, ax = Math.abs(x + 0.5 - C);
      // helmet dome
      const dome = (ax / 7.8) ** 2 + ((py - 10) / 6.8) ** 2;
      if (py <= 12 && dome <= 1) {
        if (py >= 11.2 && ax <= 4) return null;                 // face opening
        return dome > 0.7 ? '#e9c46a' : '#b8862b';              // bronze with a light rim
      }
      // red horsehair crest arching over the top of the helmet
      if (py >= 0.5 && py <= 3.6 && ax <= 8.5 - (py - 0.5) * 1.1) return (x + y) % 3 === 0 ? '#8a1714' : '#d6312a';
      // cheek guards
      if (py >= 10.5 && py <= 17 && ax >= 5.8 && ax <= 8.6) return '#b8862b';
      // face
      if (py >= 11.2 && py <= 16.6 && ax <= 4) {
        if (py <= 12.1 && ax >= 1 && ax <= 4) return '#3a2216';   // heavy brow
        if (py >= 12.6 && py <= 13.4 && ax >= 1.3 && ax <= 2.8) return '#111111'; // eyes
        if (py >= 14.8 && py <= 15.6 && ax >= 1 && ax <= 2.6) return '#8a4a2a';  // mouth
        return '#f2c29b';
      }
      // gold armour
      if (py >= 16.5 && py <= 24.5 && ax <= 11.5) {
        if (Math.floor(py) % 3 === 0) return '#f1d58a';
        return ax >= 9 ? '#b8862b' : '#d9a94a';
      }
      // red skirt with pleats
      if (py >= 24.5 && py <= 28 && ax <= 10.5) return Math.floor(ax) % 2 === 0 ? '#d6312a' : '#a4262a';
      return null;
    };
    return drawIcon(W, H, paint, 'centurion');
  }

  // Marathon: two chequered flags on crossed white poles. Each flag is a slanted block
  // of 3 x 3 pixel squares, filling the icon like the other achievements.
  function flagSvg() {
    const shear = (x) => 0.4 * (10 - x);       // the flag's top and bottom edges slope down away from the pole
    const leftFlag = (x, y) => {
      if (x < 0 || x > 10) return null;
      const py = y + 0.5, top = 4 + shear(x), bottom = 15 + shear(x);
      if (py < top || py > bottom) return null;
      const cx = Math.floor(x / 3), cy = Math.floor((py - top) / 3);
      return (cx + cy) % 2 === 0 ? '#ffffff' : '#1b1410';
    };
    const seg = (x, y, x1, y1, x2, y2) => {
      const px = x + 0.5 - x1, py = y + 0.5 - y1, sx = x2 - x1, sy = y2 - y1;
      const t = Math.max(0, Math.min(1, (px * sx + py * sy) / (sx * sx + sy * sy)));
      return Math.hypot(px - t * sx, py - t * sy) < 0.65;
    };
    const paint = (x, y) => {
      if (seg(x, y, 10, 3, 15, 22) || seg(x, y, 13, 3, 8, 22)) return '#f4f4f4';
      return leftFlag(x, y) || leftFlag(23 - x, y);
    };
    return drawIcon(24, 24, paint, 'flag');
  }

  const PIXEL_ART = { oni: oniSvg, centurion: centurionSvg };

  // The name and the rule for an achievement, under its tile (same layout as the streak badges).
  function achCaption(a, earned) {
    const el = document.createElement('div');
    el.className = 'badge-cap';
    const name = document.createElement('span');
    name.className = 'bc-name';
    name.textContent = earned ? a.name : '???';
    const note = document.createElement('span');
    note.className = 'bc-days';
    note.textContent = earned ? a.note : 'Locked';
    el.append(name, note);
    return el;
  }

  // An achievement tile with its caption, for the popup and the profile.
  function achCell(a, earned) {
    const cell = document.createElement('div');
    cell.className = 'badge-cell';
    cell.append(achArt(a, earned), achCaption(a, earned));
    return cell;
  }

  // Figures the badges are judged on, from the saved days.
  function badgeStats() {
    const all = readDays();
    const days = finishedDays(all);
    return {
      longest: streaks(days).longest,
      high: days.length ? Math.max(...days.map((d) => d.points)) : 0,
      perfect: boardStats(all).perfect,
      finished: days.length,
      speed: all.filter((d) => d.results.length >= RULES.positionsPerDay
        && d.results.every((r) => r.uci && r.secs != null && r.secs <= 10)).length,
    };
  }

  // Called when a day finishes: any newly earned badge or achievement is shown once in a popup.
  function checkBadges() {
    if (!isLive(dayKey)) return;
    const st = badgeStats();
    const profile = loadProfile();
    const seen = profile.badgesSeen || [];
    const fresh = [
      ...STREAK_BADGES.filter((b) => st.longest >= b.days).map((b) => ({ id: b.id, el: badgeCell(b, true) })),
      ...ACHIEVEMENTS.filter((a) => a.earned(st)).map((a) => ({ id: a.id, el: achCell(a, true) })),
    ].filter((c) => !seen.includes(c.id));
    if (!fresh.length) return;
    $('badgeTitle').textContent = fresh.length > 1 ? 'Badges Unlocked!' : 'Badge Unlocked!';
    profile.badgesSeen = seen.concat(fresh.map((c) => c.id));
    localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
    const list = $('badgeList');
    list.innerHTML = '';
    fresh.forEach((c) => list.appendChild(c.el));
    $('badgeBackdrop').hidden = false;
  }

  function tile(label, value, sub) {
    const el = document.createElement('div');
    el.className = 'stat-tile';
    el.innerHTML = `<span class="stat-label">${label}</span><span class="stat-value">${value}</span><span class="stat-sub">${sub}</span>`;
    return el;
  }

  function renderProfile() {
    const profile = loadProfile();
    $('profileName').value = profile.username || '';
    $('profileTitle').textContent = profile.username || 'Profile';

    const all = readDays();
    const days = finishedDays(all);
    const s = streaks(days);
    const b = boardStats(all);
    const max = RULES.positionsPerDay * 100;
    const avg = days.length ? Math.round(days.reduce((t, d) => t + d.points, 0) / days.length) : 0;
    const high = days.length ? Math.max(...days.map((d) => d.points)) : 0;
    const root = $('profileStats');
    root.innerHTML = '';

    const grid = document.createElement('div');
    grid.className = 'stat-grid';
    grid.append(
      tile('Streak', s.current, s.current === 1 ? 'day now' : 'days now'),
      tile('Best streak', s.longest, s.longest === 1 ? 'day' : 'days'),
      tile('Average', days.length ? avg : '-', days.length ? `of ${max}` : 'no days yet'),
      tile('High score', days.length ? high : '-', days.length ? `of ${max}` : 'no days yet'),
      tile('Perfect', b.perfect, 'exact best moves'),
      tile('Days played', days.length, 'complete days'),
    );
    root.appendChild(grid);

    const meter = document.createElement('div');
    meter.className = 'perfect-meter';
    meter.innerHTML = `<div class="meter-head"><span>Perfect move rate</span><span>${b.perfectPct.toFixed(1)}%</span></div>` +
      `<div class="meter"><div class="meter-fill" style="width:${b.perfectPct}%"></div></div>` +
      `<div class="stat-sub">${b.perfect} of ${b.boards} boards</div>`;
    root.appendChild(meter);

    const chart = document.createElement('div');
    chart.className = 'chart';
    chart.innerHTML = '<h4>Last 14 days</h4>';
    const bars = document.createElement('div');
    bars.className = 'bars';
    recentDays(all).forEach((d) => {
      const col = document.createElement('div');
      col.className = 'bar-col';
      const bar = document.createElement('div');
      bar.className = 'bar' + (d.complete ? '' : ' partial') + (d.played ? '' : ' empty');
      bar.style.height = `${(d.points / max) * 100}%`;
      const label = document.createElement('span');
      label.className = 'bar-label';
      label.textContent = dayOfMonth(d.num);
      col.append(bar, label);
      bars.appendChild(col);
    });
    chart.appendChild(bars);
    root.appendChild(chart);

    const badges = document.createElement('div');
    badges.className = 'badges';
    badges.innerHTML = '<h4>Streak badges</h4>';
    const badgeGrid = document.createElement('div');
    badgeGrid.className = 'badge-cells';
    STREAK_BADGES.forEach((b) => badgeGrid.appendChild(badgeCell(b, s.longest >= b.days)));
    badges.appendChild(badgeGrid);
    root.appendChild(badges);

    const ach = document.createElement('div');
    ach.className = 'badges';
    ach.innerHTML = '<h4>Achievements</h4>';
    const achGrid = document.createElement('div');
    achGrid.className = 'ach-grid';
    const st = badgeStats();
    ACHIEVEMENTS.forEach((a) => achGrid.appendChild(achCell(a, a.earned(st))));
    ach.appendChild(achGrid);
    root.appendChild(ach);
  }

  function openProfile() {
    renderProfile();
    $('profileBackdrop').hidden = false;
  }

  function saveProfile() {
    const name = $('profileName').value.trim().slice(0, 16);
    const profile = loadProfile();
    if (name) profile.username = name;
    else delete profile.username;
    localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
    $('profileName').value = name;
    $('profileTitle').textContent = name || 'Profile';
  }

  // ---------- Move progress to another device ----------
  // The code is the username plus every saved day, gzipped when the browser can
  // (prefix G) and plain otherwise (prefix P), then base64url-encoded.
  function toBase64Url(bytes) {
    let s = '';
    bytes.forEach((b) => { s += String.fromCharCode(b); });
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function fromBase64Url(str) {
    const s = atob(str.replace(/-/g, '+').replace(/_/g, '/'));
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }

  async function encodeProgress() {
    const days = {};
    const prefix = 'kingsgambit-v2:';
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k.startsWith(prefix)) continue;
      const key = k.slice(prefix.length);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || !isLive(key)) continue;
      days[key] = JSON.parse(localStorage.getItem(k));
    }
    const data = { v: 1, profile: loadProfile(), days };
    const bytes = new TextEncoder().encode(JSON.stringify(data));
    if (window.CompressionStream) {
      const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
      return 'G' + toBase64Url(new Uint8Array(await new Response(stream).arrayBuffer()));
    }
    return 'P' + toBase64Url(bytes);
  }

  async function decodeProgress(code) {
    const bytes = fromBase64Url(code.slice(1));
    let json;
    if (code[0] === 'G') {
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
      json = await new Response(stream).text();
    } else if (code[0] === 'P') {
      json = new TextDecoder().decode(bytes);
    } else {
      throw new Error('unknown code');
    }
    const data = JSON.parse(json);
    if (data.v !== 1 || !data.days || typeof data.days !== 'object') throw new Error('bad code');
    return data;
  }

  async function copyProgress() {
    const status = $('profileSyncStatus');
    const code = await encodeProgress();
    $('profileCode').value = code;
    try {
      await navigator.clipboard.writeText(code);
      status.textContent = 'Copied. Paste it on your other device and tap Restore.';
    } catch (e) {
      $('profileCode').select();
      status.textContent = 'Could not copy automatically. Select the code above and copy it.';
    }
  }

  // Keeps whichever copy of each day has more boards answered.
  async function restoreProgress() {
    const status = $('profileSyncStatus');
    let data;
    try {
      data = await decodeProgress($('profileCode').value.replace(/\s+/g, ''));
    } catch (e) {
      status.textContent = 'That code is not valid. Check that it was copied in full.';
      return;
    }
    let restored = 0;
    let restoredToday = false;
    Object.entries(data.days).forEach(([key, day]) => {
      if (!day || !Array.isArray(day.results)) return;
      if (day.results.length > loadDay(key).results.length) {
        localStorage.setItem(storageKey(key), JSON.stringify(day));
        restored++;
        if (key === dateKey()) restoredToday = true;
      }
    });
    const incoming = data.profile || { username: data.username };
    const local = loadProfile();
    const merged = { ...local, badgesSeen: [...new Set([...(local.badgesSeen || []), ...(incoming.badgesSeen || [])])] };
    if (incoming.username) merged.username = incoming.username.slice(0, 16);
    localStorage.setItem(PROFILE_KEY, JSON.stringify(merged));
    if (restoredToday) {
      // Today's board state is held in memory, so reload to pick up the restored day.
      location.reload();
      return;
    }
    status.textContent = restored
      ? `Restored ${restored} day${restored === 1 ? '' : 's'}. Your stats are updated.`
      : 'Nothing new to restore: this browser already has those days.';
    renderProfile();
  }

  // The avatar opens the profile box. Closes with its button, Save then Close,
  // a tap on the dimmed background, or Escape.
  function setupProfile() {
    const backdrop = $('profileBackdrop');
    const syncBackdrop = $('syncBackdrop');
    const close = () => { backdrop.hidden = true; };
    const closeSync = () => { syncBackdrop.hidden = true; };
    $('profileBtn').addEventListener('click', openProfile);
    $('profileSave').addEventListener('click', saveProfile);
    $('profileName').addEventListener('keydown', (e) => { if (e.key === 'Enter') saveProfile(); });
    $('profileClose').addEventListener('click', close);
    $('profileSyncOpen').addEventListener('click', () => {
      $('profileSyncStatus').textContent = '';
      syncBackdrop.hidden = false;
    });
    $('syncClose').addEventListener('click', closeSync);
    $('profileCopy').addEventListener('click', copyProgress);
    $('profileRestoreGo').addEventListener('click', restoreProgress);
    $('badgeClose').addEventListener('click', () => { $('badgeBackdrop').hidden = true; });
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
    syncBackdrop.addEventListener('click', (e) => { if (e.target === syncBackdrop) closeSync(); });
    // Escape closes the popup on top: the move/restore box first, then the profile.
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (!$('badgeBackdrop').hidden) $('badgeBackdrop').hidden = true;
      else if (!syncBackdrop.hidden) closeSync();
      else close();
    });
  }

  // The "i" opens the scoring explanation as its own box. Closes with the button,
  // a tap on the dimmed background, or Escape.
  function setupScoreInfo() {
    const btn = $('infoBtn');
    const backdrop = $('scoreInfoBackdrop');
    const setOpen = (open) => { backdrop.hidden = !open; };
    btn.addEventListener('click', () => setOpen(true));
    $('scoreInfoClose').addEventListener('click', () => setOpen(false));
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop) setOpen(false); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setOpen(false); });
  }

  // The board preview opens centred over the page. Closes with its button,
  // a tap on the dimmed background, or Escape.
  function setupBoardModal() {
    const backdrop = $('boardModalBackdrop');
    const close = () => { backdrop.hidden = true; };
    $('boardModalClose').addEventListener('click', close);
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  }

  async function init() {
    window.setupTheme();
    setFrameWidth();

    const res = await fetch('positions.json?v=173');
    const data = await res.json();
    dayKey = dateKey();
    today = pickToday(data.positions, dayKey);
    dayState = loadDay(dayKey);

    $('board').addEventListener('pointerdown', onBoardDown);
    $('lockBtn').addEventListener('click', lockMove);
    $('nextBtn').addEventListener('click', nextPosition);
    $('copyBtn').addEventListener('click', copyResults);
    $('startBtn').addEventListener('click', startGame);
    setupScoreInfo();
    setupBoardModal();
    setupProfile();
    // If the page is still open when the day changes, reload so the new day's boards load.
    const reloadIfNewDay = () => { if (dayKey && dateKey() !== dayKey) location.reload(); };
    setInterval(reloadIfNewDay, 60 * 1000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reloadIfNewDay(); });
    window.addEventListener('focus', reloadIfNewDay);
    // iPhone Safari ignores the viewport zoom lock for pinch, so block that gesture here.
    ['gesturestart', 'gesturechange', 'gestureend'].forEach((type) =>
      document.addEventListener(type, (e) => e.preventDefault()));
    // Touch handling: the browser never handles a touch itself, so it cannot zoom.
    // Multi-finger moves are blocked too (pinch).
    document.addEventListener('touchmove', (e) => {
      if (e.touches.length > 1) e.preventDefault();
    }, { passive: false });
    // The profile popup is the one place that scrolls. Touches that start inside it
    // are left alone, so it scrolls and its buttons click normally.
    const inProfile = (e) => !!(e.target.closest && e.target.closest('#profileBox'));
    document.addEventListener('touchstart', (e) => {
      if (inProfile(e)) return;
      e.preventDefault();
    }, { passive: false });
    // Buttons are triggered from touchend, since preventing touchend stops the
    // browser's own double-tap zoom. Board moves use pointer events, which still fire.
    document.addEventListener('touchend', (e) => {
      if (inProfile(e)) return;
      e.preventDefault();
      const btn = e.target.closest && e.target.closest('button');
      if (btn && !btn.disabled) btn.click();
    }, { passive: false });
    $('undoBtn').addEventListener('click', undoMove);
    window.addEventListener('resize', () => {
      if (!$('summary').hidden) fitSummaryText();
      if (current && !$('play').hidden) {
        fitBoard();
        playBoardPx = Math.round($('board').getBoundingClientRect().width) || null;
      }
      setFrameWidth();
    });

    if (document.fonts) document.fonts.ready.then(() => { if (!$('summary').hidden) fitSummaryText(); });
    if (dayState.results.length >= today.length) {
      const { board, sideWhite } = parseFen(today[0].fen);
      current = { pos: today[0], board, sideWhite };
      renderSummary();
    } else {
      // Wait for the player to press Start before the clock runs.
      $('dateLabel').textContent = dayKey;
      boardShown = Math.min(dayState.results.length + 1, today.length);
      setProgress('-');
      $('score').textContent = `Score ${dayState.results.reduce((s, r) => s + r.points, 0)}`;
      $('startBtn').textContent = dayState.results.length ? 'Continue' : 'Start';
      $('start').hidden = false;
      $('play').hidden = true;
    }
  }

  function startGame() {
    $('start').hidden = true;
    startPosition(dayState.results.length);
  }

  init().catch((err) => {
    $('play').hidden = true;
    $('summary').hidden = false;
    $('summary').textContent = 'Could not load today’s puzzle: ' + err.message;
  });
})();

(function () {
  "use strict";

  /* ============================================================
   * 常量与状态
   * ============================================================ */
  const N = 15;
  const BLACK = 1, WHITE = 2;
  const PLAYER = BLACK, AI = WHITE;
  const DIRS2 = [[1, 0], [0, 1], [1, 1], [1, -1]];
  const DIFFICULTY_DEPTH = { easy: 2, normal: 3, hard: 4 };
  const CENTER = 7;

  // 动效节奏：所有时长集中在这里，方便统一调整
  const T = {
    dropFall: 160,
    dropSettle: 300,
    dropTotal: 460,
    ripple: 340,
    markerDraw: 260,
    markerFade: 160,
    markerBreath: 2400,
    markerBreathUntil: 7200,
    undo: 230,
    restart: 430,
    winRingDelay: 70,
    winRingDur: 380,
    winLineDelay: 200,
    winLineDur: 460,
    winDimDelay: 260,
    winDimDur: 520,
    winSoundDelay: 600,
    winModalDelay: 780,
    winGlintUntil: 10000,
    aiThinkMin: 380,
    aiThinkDelay: 260
  };

  const state = {
    mode: "pvp",
    difficulty: "normal",
    turn: BLACK,
    board: null,
    moves: [],
    lastMove: null,
    status: "playing",
    winner: 0,
    winLine: [],
    busy: false
  };

  // 联机模式：棋盘仍由 game.js 绘制，规则与轮次以服务器下发为准
  const online = {
    active: false,
    myColor: 0,          // 0 = 观战者
    phase: "waiting",    // waiting | countdown | playing | ended
    canMove: false,
    gameNo: 0,
    pendingCell: null,
    pendingTimer: 0,
    hooks: { move: null, rematch: null, leave: null }
  };


  let margin = 0, spacing = 0;
  let cssSize = 0, dpr = 1;
  let aiToken = 0;
  let searchDeadline = 0;
  let searchTimeUp = false;
  // 3D 场景壳使用：离开棋馆时暂停 AI 与临时弹层，不改变任何棋局规则
  let sceneActive = true;

  const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  let reduceMotion = motionQuery.matches;
  const finePointerQuery = window.matchMedia("(hover: hover) and (pointer: fine)");

  /* ============================================================
   * DOM 与图层
   * ============================================================ */
  const canvas = document.getElementById("board");
  const ctx = canvas.getContext("2d");
  const boardWrap = document.getElementById("boardWrap");
  const statusEl = document.getElementById("status");
  const statusText = document.getElementById("statusText");
  const busyEl = document.getElementById("busyText");
  const undoBtn = document.getElementById("undoBtn");
  const restartBtn = document.getElementById("restartBtn");
  const soundToggle = document.getElementById("soundToggle");
  const winModal = document.getElementById("winModal");
  const modalText = document.getElementById("modalTitle");
  const modalSub = document.getElementById("modalSub");
  const modalRestart = document.getElementById("modalRestart");
  const pendingBar = document.getElementById("pendingBar");
  const pendingDot = document.getElementById("pendingDot");
  const pendingText = document.getElementById("pendingText");
  const pendingCancel = document.getElementById("pendingCancel");
  const pendingConfirm = document.getElementById("pendingConfirm");
  const modeSeg = document.getElementById("modeSeg");
  const diffSeg = document.getElementById("diffSeg");
  const modeButtons = {
    pvp: document.getElementById("modePvp"),
    pve: document.getElementById("modePve")
  };
  const diffButtons = {
    easy: document.getElementById("diffEasy"),
    normal: document.getElementById("diffNormal"),
    hard: document.getElementById("diffHard")
  };

  const boardLayer = document.createElement("canvas");
  const boardCtx = boardLayer.getContext("2d");
  const stonesLayer = document.createElement("canvas");
  const stonesCtx = stonesLayer.getContext("2d");

  /* ============================================================
   * 视觉状态（与棋局规则完全分离）
   * ============================================================ */
  const activeDrops = new Map();   // 正在下落的棋子
  let ripples = [];                // 落子涟漪
  let ghosts = [];                 // 悔棋退场棋子
  let restartFade = null;          // 重开时整盘棋子淡出
  let winAnim = null;              // 胜利/平局时间轴
  let markerAnim = null;           // 当前最后一手
  let prevMarker = null;           // 上一手标记（淡出）
  let hover = { x: 0, y: 0, alpha: 0, target: 0, vx: 0, vy: 0, tx: 0, ty: 0 };
  let hoverCell = null;
  let pending = null;          // 触屏端待确认落子：{x,y,color,...}
  let touchTap = null;         // 触屏 tap 识别
  let suppressClickUntil = 0;  // 防止浏览器合成 click 双触发

  let running = false;
  let dirty = true;
  let lastFrame = performance.now();
  let lastPaint = 0;

  /* ============================================================
   * 基础工具
   * ============================================================ */
  const inBounds = (x, y) => x >= 0 && x < N && y >= 0 && y < N;
  const other = (c) => (c === BLACK ? WHITE : BLACK);
  const isFull = () => state.moves.length >= N * N;
  const cellKey = (x, y) => x + "," + y;
  const clamp01 = (v) => v < 0 ? 0 : v > 1 ? 1 : v;
  const easeOutCubic = (p) => 1 - Math.pow(1 - p, 3);
  const easeOutQuint = (p) => 1 - Math.pow(1 - p, 5);
  const easeInQuad = (p) => p * p;

  function noise(x, y) {
    const v = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
    return v - Math.floor(v);
  }

  function ptX(i) { return margin + i * spacing; }
  function ptY(j) { return margin + j * spacing; }

  /* ============================================================
   * 判定：连线与判胜
   * ============================================================ */
  function scanLine(x, y, dx, dy, color) {
    const line = [];
    while (inBounds(x, y) && state.board[y][x] === color) {
      line.push([x, y]);
      x += dx;
      y += dy;
    }
    return line;
  }

  // 找出包含“最后一手”的连续 5 子，避免长连时最后一手不在高亮里
  function findWinLine(color, last) {
    if (!last) return [];
    for (const [dx, dy] of DIRS2) {
      const before = [];
      let x = last.x - dx, y = last.y - dy;
      while (inBounds(x, y) && state.board[y][x] === color) {
        before.unshift([x, y]);
        x -= dx; y -= dy;
      }
      const after = [];
      x = last.x + dx; y = last.y + dy;
      while (inBounds(x, y) && state.board[y][x] === color) {
        after.push([x, y]);
        x += dx; y += dy;
      }
      const line = before.concat([[last.x, last.y]], after);
      if (line.length >= 5) {
        const idx = before.length;
        const start = Math.max(0, Math.min(idx - 2, line.length - 5));
        return line.slice(start, start + 5);
      }
    }
    return [];
  }

  /* ============================================================
   * AI：启发式评分 + alpha-beta
   * ============================================================ */
  function patternScore(len, openEnds) {
    if (len >= 5) return 1e5 + len * 10;
    if (len === 4) return openEnds >= 1 ? 9e4 : 4e3;
    if (len === 3) return openEnds === 2 ? 8e3 : openEnds === 1 ? 3e3 : 8e2;
    if (len === 2) return openEnds === 2 ? 8e2 : openEnds === 1 ? 3e2 : 3e1;
    return 0;
  }

  function countDir(x, y, dx, dy, color) {
    let n = 1, ex = x + dx, ey = y + dy;
    while (inBounds(ex, ey) && state.board[ey][ex] === color) { n++; ex += dx; ey += dy; }
    let sx = x - dx, sy = y - dy;
    while (inBounds(sx, sy) && state.board[sy][sx] === color) { n++; sx -= dx; sy -= dy; }
    let open = 0;
    if (inBounds(ex, ey) && state.board[ey][ex] === 0) open++;
    if (inBounds(sx, sy) && state.board[sy][sx] === 0) open++;
    return [n, open];
  }

  function moveScore(x, y, color) {
    const enemy = other(color);
    let score = 0;
    for (const [dx, dy] of DIRS2) {
      const [n, open] = countDir(x, y, dx, dy, color);
      score += patternScore(n, open);
      const [n2, open2] = countDir(x, y, dx, dy, enemy);
      score += patternScore(n2, open2) * 0.8;
    }
    return score;
  }

  function isWinAt(x, y, color) {
    for (const [dx, dy] of DIRS2) {
      const len = scanLine(x + dx, y + dy, dx, dy, color).length +
                  scanLine(x - dx, y - dy, -dx, -dy, color).length + 1;
      if (len >= 5) return true;
    }
    return false;
  }

  function boardHasStone() {
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++)
        if (state.board[y][x] !== 0) return true;
    return false;
  }

  // 只收集已有棋子附近 2 格内的空位，避免每个节点扫描整张棋盘
  function collectCandidates() {
    const seen = new Set();
    const list = [];
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        if (state.board[y][x] === 0) continue;
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            const nx = x + dx, ny = y + dy;
            if (!inBounds(nx, ny) || state.board[ny][nx] !== 0) continue;
            const key = ny * N + nx;
            if (seen.has(key)) continue;
            seen.add(key);
            list.push([nx, ny]);
          }
        }
      }
    }
    return list;
  }

  function staticEval(color) {
    let s = 0;
    const cells = collectCandidates();
    for (const [x, y] of cells) {
      s += moveScore(x, y, color);
      s -= moveScore(x, y, other(color));
    }
    return s;
  }

  function genMoves() {
    const moves = [];
    const cells = collectCandidates();
    // 空棋盘下天元；棋盘已满则无棋可下，不能返回天元覆盖已有棋子
    if (cells.length === 0) return boardHasStone() ? [] : [[CENTER, CENTER]];
    for (const [x, y] of cells) {
      const score = moveScore(x, y, AI) + moveScore(x, y, PLAYER) +
                    (CENTER - Math.hypot(x - CENTER, y - CENTER)) * 0.4 +
                    Math.random() * 18;
      moves.push([x, y, score]);
    }
    moves.sort((a, b) => b[2] - a[2]);
    return moves.slice(0, 12).map((m) => [m[0], m[1]]);
  }

  function alphabeta(color, depth, alpha, beta) {
    if (searchTimeUp) return 0;
    if (performance.now() > searchDeadline) { searchTimeUp = true; return 0; }
    if (depth === 0) return staticEval(color);
    const moves = genMoves();
    if (moves.length === 0) return staticEval(color);
    let best = -Infinity;
    for (const [x, y] of moves) {
      state.board[y][x] = color;
      let v;
      if (isWinAt(x, y, color)) v = 1e9;
      else v = -alphabeta(other(color), depth - 1, -beta, -alpha);
      state.board[y][x] = 0;
      if (searchTimeUp) return 0;
      if (v > best) best = v;
      if (best >= beta) break;
      if (best > alpha) alpha = best;
    }
    return best;
  }

  function bestMove() {
    const budget = state.difficulty === "hard" ? 160 :
                   state.difficulty === "normal" ? 90 : 40;
    searchDeadline = performance.now() + budget;
    searchTimeUp = false;

    const roots = genMoves();
    let best = roots.length ? roots[0] : null;
    let bestScore = Infinity;
    for (const [x, y] of roots) {
      state.board[y][x] = AI;
      if (isWinAt(x, y, AI)) { state.board[y][x] = 0; return [x, y]; }
      const v = alphabeta(PLAYER, DIFFICULTY_DEPTH[state.difficulty] - 1, -Infinity, Infinity);
      state.board[y][x] = 0;
      if (searchTimeUp) break;
      if (v < bestScore) { bestScore = v; best = [x, y]; }
      if (performance.now() > searchDeadline) break;
    }
    return best;
  }

  /* ============================================================
   * Canvas 绘制：棋盘
   * ============================================================ */
  function drawBoard(c, W) {
    c.clearRect(0, 0, W, W);

    const bg = c.createLinearGradient(0, 0, 0, W);
    bg.addColorStop(0, "#edddc5");
    bg.addColorStop(0.42, "#e6d2b2");
    bg.addColorStop(0.58, "#e2cbaa");
    bg.addColorStop(1, "#dbc2a0");
    c.fillStyle = bg;
    c.fillRect(0, 0, W, W);

    // 左上暖光，让木面有被灯照到的感觉
    const warm = c.createRadialGradient(W * 0.26, W * 0.16, 0, W * 0.26, W * 0.16, W * 0.72);
    warm.addColorStop(0, "rgba(255, 246, 220, 0.16)");
    warm.addColorStop(0.55, "rgba(255, 246, 220, 0.04)");
    warm.addColorStop(1, "rgba(255, 246, 220, 0)");
    c.fillStyle = warm;
    c.fillRect(0, 0, W, W);

    // 木纹
    c.save();
    for (let i = 0; i < 16; i++) {
      const x = spacing * (0.62 + noise(i * 2 + 0.3, 0.7) * 13.6);
      c.globalAlpha = 0.025 + noise(i, 9) * 0.05;
      c.strokeStyle = noise(i, 3) > 0.5 ? "#463624" : "#fff";
      c.lineWidth = 1;
      c.beginPath();
      c.moveTo(x, margin - 2);
      c.lineTo(x, W - margin + 2);
      c.stroke();
    }
    for (let j = 0; j < 16; j++) {
      const y = spacing * (0.62 + noise(0.2, j * 2 + 0.9) * 13.6);
      c.globalAlpha = 0.025 + noise(j, 8) * 0.05;
      c.strokeStyle = noise(j, 4) > 0.5 ? "#463624" : "#fff";
      c.lineWidth = 1;
      c.beginPath();
      c.moveTo(margin - 2, y);
      c.lineTo(W - margin + 2, y);
      c.stroke();
    }
    c.restore();

    // 四周暗角
    const v = c.createRadialGradient(W / 2, W / 2, W * 0.40, W / 2, W / 2, W * 0.52);
    v.addColorStop(0, "rgba(0,0,0,0)");
    v.addColorStop(0.70, "rgba(44,34,20,0.05)");
    v.addColorStop(1, "rgba(44,34,20,0.21)");
    c.fillStyle = v;
    c.fillRect(0, 0, W, W);

    // 星位
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 3; j++)
        drawStar(c, ptX(3 + i * 4), ptY(3 + j * 4));

    // 网格线：阴影 + 高光
    c.save();
    c.shadowColor = "rgba(70,48,22,0.5)";
    c.shadowBlur = 1.8;
    c.lineWidth = 1;
    c.strokeStyle = "rgba(54,34,16,0.7)";
    for (let i = 0; i < N; i++) {
      c.beginPath(); c.moveTo(ptX(i), margin - 1); c.lineTo(ptX(i), W - margin + 1); c.stroke();
      c.beginPath(); c.moveTo(margin - 1, ptY(i)); c.lineTo(W - margin + 1, ptY(i)); c.stroke();
    }
    c.shadowBlur = 0;
    c.strokeStyle = "rgba(255,240,190,0.32)";
    c.lineWidth = 0.8;
    for (let i = 0; i < N; i++) {
      c.beginPath(); c.moveTo(ptX(i), margin); c.lineTo(ptX(i), W - margin); c.stroke();
      c.beginPath(); c.moveTo(margin, ptY(i)); c.lineTo(W - margin, ptY(i)); c.stroke();
    }
    c.restore();
  }

  function drawStar(c, cx, cy) {
    const r = spacing * 0.34;
    c.beginPath();
    c.arc(cx, cy, r, 0, Math.PI * 2);
    c.fillStyle = "rgba(52,32,12,0.30)";
    c.fill();
    c.beginPath();
    c.arc(cx, cy, r * 0.5, 0, Math.PI * 2);
    c.fillStyle = "rgba(116,86,36,0.42)";
    c.fill();
  }

  /* ============================================================
   * Canvas 绘制：棋子
   * ============================================================ */
  function drawStoneShadow(c, x, y, color, lift, scale, alpha) {
    const r = spacing * 0.435 * scale;
    const off = spacing * (0.10 + lift * 0.22);
    const rad = r * (1.05 + lift * 0.20);
    const strength = (color === BLACK ? 0.55 : 0.32) * (1 - lift * 0.45) * alpha;
    if (strength <= 0.001) return;
    c.save();
    c.translate(x, y + off);
    c.scale(1, 0.46);
    const g = c.createRadialGradient(0, 0, rad * 0.12, 0, 0, rad);
    g.addColorStop(0, "rgba(18,10,3," + strength + ")");
    g.addColorStop(0.55, "rgba(18,10,3," + (strength * 0.55) + ")");
    g.addColorStop(1, "rgba(18,10,3,0)");
    c.fillStyle = g;
    c.beginPath();
    c.arc(0, 0, rad, 0, Math.PI * 2);
    c.fill();
    c.restore();
  }

  function drawStoneBody(c, x, y, color, sx, sy, alpha) {
    if (alpha <= 0.001) return;
    const r = spacing * 0.435;
    const isBlack = color === BLACK;
    c.save();
    c.translate(x, y);
    c.scale(sx, sy);
    c.globalAlpha = alpha;

    const g = c.createRadialGradient(-r * 0.22, -r * 0.22, r * 0.08, 0, 0, r);
    if (isBlack) {
      g.addColorStop(0, "#3d2a15");
      g.addColorStop(0.42, "#1d130a");
      g.addColorStop(0.86, "#0f0a06");
      g.addColorStop(1, "#2c1d0e");
    } else {
      g.addColorStop(0, "#fdf6ea");
      g.addColorStop(0.5, "#fffdf6");
      g.addColorStop(1, "#e6d6c4");
    }
    c.beginPath();
    c.arc(0, 0, r, 0, Math.PI * 2);
    c.fillStyle = g;
    c.fill();

    const h = c.createRadialGradient(-r * 0.30, -r * 0.30, 0, -r * 0.30, -r * 0.30, r * 0.58);
    h.addColorStop(0, isBlack ? "rgba(255,210,130,0.38)" : "rgba(255,255,255,0.82)");
    h.addColorStop(0.72, "rgba(255,255,255,0)");
    c.fillStyle = h;
    c.beginPath();
    c.arc(0, 0, r, 0, Math.PI * 2);
    c.fill();

    if (isBlack) {
      c.strokeStyle = "rgba(255,208,130,0.16)";
      c.lineWidth = spacing * 0.018;
      c.beginPath();
      c.arc(0, 0, r * 0.985, 0, Math.PI * 2);
      c.stroke();
    } else {
      c.strokeStyle = "rgba(90,68,48,0.82)";
      c.lineWidth = spacing * 0.032;
      c.beginPath();
      c.arc(0, 0, r, 0, Math.PI * 2);
      c.stroke();
    }
    c.restore();
  }

  function drawPiece(c, x, y, color) {
    drawStoneShadow(c, x, y, color, 0, 1, 1);
    drawStoneBody(c, x, y, color, 1, 1, 1);
  }

  /* ============================================================
   * Canvas 绘制：悬停、最后一手、涟漪、退场
   * ============================================================ */
  function drawHoverPreview(c) {
    if (hover.alpha <= 0.005) return;
    const x = hover.vx, y = hover.vy;
    const color = state.turn;
    const r = spacing * 0.435 * (0.92 + 0.08 * hover.alpha);
    const a = hover.alpha;
    c.save();
    c.globalAlpha = a * 0.56;
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color === BLACK ? "#2d1a06" : "#f6f1e6");
    g.addColorStop(0.72, color === BLACK ? "rgba(45,26,6,0.55)" : "rgba(246,241,230,0.62)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    c.fillStyle = g;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
    c.globalAlpha = a * 0.34;
    c.strokeStyle = "rgba(250,220,150,0.9)";
    c.lineWidth = 1;
    c.beginPath();
    c.arc(x, y, r * 0.98, 0, Math.PI * 2);
    c.stroke();
    c.restore();
  }

  /* 触屏端待确认落子：只画半透明棋子 + 柔和金圈，不改变真实棋盘。 */
  function drawPendingPreview(c, now) {
    if (!pending) return;
    const x = ptX(pending.x);
    const y = ptY(pending.y);
    const color = pending.color;
    const reduced = reduceMotion;

    drawStoneBody(c, x, y, color, 1, 1, reduced ? 0.55 : 0.58);

    const phase = reduced ? 0.5 : (now / 420) % (Math.PI * 2);
    const pulse = 0.5 + 0.5 * Math.sin(phase);
    const ringR = spacing * (0.52 + (reduced ? 0 : 0.025 * pulse));

    c.save();
    c.globalAlpha = reduced ? 0.75 : (0.45 + 0.25 * pulse);
    c.strokeStyle = "rgba(255,226,150,0.95)";
    c.lineWidth = Math.max(1.2, spacing * 0.045);
    c.beginPath();
    c.arc(x, y, ringR, 0, Math.PI * 2);
    c.stroke();
    c.restore();
  }

  function drawMarkerShape(c, x, y, alpha, progress) {
    if (alpha <= 0.005 || progress <= 0) return;
    const r = spacing * 0.50;
    const start = -Math.PI / 2;
    const end = start + Math.PI * 2 * progress;
    c.save();
    c.globalAlpha = alpha;
    c.lineCap = "round";
    c.shadowColor = "rgba(250,214,118,0.85)";
    c.shadowBlur = spacing * 0.45;
    c.beginPath();
    c.arc(x, y, r, start, end);
    c.strokeStyle = "rgba(255,224,132,0.96)";
    c.lineWidth = spacing * 0.055;
    c.stroke();
    c.shadowBlur = 0;
    if (progress > 0.98) {
      c.beginPath();
      c.arc(x, y, spacing * 0.145, 0, Math.PI * 2);
      c.fillStyle = "rgba(246,204,86,0.98)";
      c.fill();
    }
    c.restore();
  }

  function drawLastMarker(c, now) {
    if (prevMarker) {
      const p = clamp01((now - prevMarker.start) / T.markerFade);
      drawMarkerShape(c, ptX(prevMarker.x), ptY(prevMarker.y), 1 - p, 1);
    }
    if (!markerAnim) return;
    const elapsed = now - markerAnim.start;
    if (elapsed < 0) return;
    const p = reduceMotion ? 1 : clamp01(elapsed / T.markerDraw);
    if (p <= 0) return;

    let alpha = 1;
    let radiusScale = 1;
    const breathElapsed = elapsed - T.markerDraw;
    if (breathElapsed > 0 && breathElapsed < T.markerBreathUntil) {
      const b = 0.5 + 0.5 * Math.sin((breathElapsed / T.markerBreath) * Math.PI * 2);
      alpha = 0.72 + 0.28 * b;
      radiusScale = 1 + 0.012 * b;
    }
    if (winAnim) {
      alpha *= clamp01(1 - (now - winAnim.start) / 420);
    }
    const x = ptX(markerAnim.x), y = ptY(markerAnim.y);
    const stoneColor = state.board[markerAnim.y] ? state.board[markerAnim.y][markerAnim.x] : 0;
    if (stoneColor === WHITE) {
      c.save();
      c.globalAlpha = alpha * 0.32;
      c.beginPath();
      c.arc(x, y, spacing * 0.535, 0, Math.PI * 2);
      c.strokeStyle = "rgba(60,36,12,0.9)";
      c.lineWidth = spacing * 0.085;
      c.stroke();
      c.restore();
    }
    if (radiusScale !== 1) {
      c.save();
      c.translate(x, y);
      c.scale(radiusScale, radiusScale);
      drawMarkerShape(c, 0, 0, alpha, p);
      c.restore();
    } else {
      drawMarkerShape(c, x, y, alpha, p);
    }
  }

  function drawRipples(c, now) {
    for (const rp of ripples) {
      const p = clamp01((now - rp.start) / rp.dur);
      if (p <= 0 || p >= 1) continue;
      const e = easeOutCubic(p);
      const r = spacing * (0.55 + 1.02 * e);
      c.save();
      c.globalAlpha = (1 - p) * 0.38;
      c.strokeStyle = "rgba(255,226,150,0.9)";
      c.shadowColor = "rgba(250,210,110,0.55)";
      c.shadowBlur = spacing * 0.28;
      c.lineWidth = Math.max(0.6, spacing * 0.045 * (1 - p));
      c.beginPath();
      c.arc(ptX(rp.x), ptY(rp.y), r, 0, Math.PI * 2);
      c.stroke();
      c.restore();
    }
  }

  function drawDrop(c, drop, now) {
    const t = now - drop.start;
    if (t < 0) return;
    const x = ptX(drop.x), y = ptY(drop.y);
    let dy = 0, base = 1, sx = 1, sy = 1, lift = 0;
    if (t < T.dropFall) {
      const p = clamp01(t / T.dropFall);
      const e = easeInQuad(p);
      dy = -spacing * 0.55 * (1 - e);
      base = 0.88 + 0.12 * e;
      lift = 1 - e;
    } else {
      const p = clamp01((t - T.dropFall) / T.dropSettle);
      const damp = Math.exp(-5.5 * p) * Math.cos(p * Math.PI * 2.6);
      sx = 1 + 0.045 * damp;
      sy = 1 - 0.065 * damp;
      lift = 0;
    }
    drawStoneShadow(c, x, y, drop.color, lift, base, 1);
    drawStoneBody(c, x, y + dy, drop.color, base * sx, base * sy, 1);
  }

  function drawGhosts(c, now) {
    for (const g of ghosts) {
      const p = clamp01((now - g.start) / g.dur);
      if (p <= 0) continue;
      if (p >= 1) continue;
      const e = easeOutCubic(p);
      const scale = 1 - 0.08 * e;
      const alpha = 1 - p;
      drawStoneShadow(c, ptX(g.x), ptY(g.y), g.color, e, scale, alpha * 0.6);
      drawStoneBody(c, ptX(g.x), ptY(g.y) - spacing * 0.30 * e, g.color, scale, scale, alpha);
    }
  }

  function drawRestartFade(c, now) {
    if (!restartFade) return;
    const p = clamp01((now - restartFade.start) / restartFade.dur);
    if (p <= 0 || p >= 1) return;
    const e = easeOutCubic(p);
    c.save();
    c.globalAlpha = 1 - p;
    c.translate(cssSize / 2, cssSize / 2 - spacing * 0.10 * e);
    c.scale(1 + 0.018 * e, 1 + 0.018 * e);
    c.drawImage(restartFade.canvas, -cssSize / 2, -cssSize / 2, cssSize, cssSize);
    c.restore();
  }

  /* ============================================================
   * Canvas 绘制：胜利编排
   * ============================================================ */
  function drawWinDim(c, now) {
    if (!winAnim) return;
    const p = clamp01((now - winAnim.start - T.winDimDelay) / T.winDimDur);
    if (p <= 0) return;
    const e = easeOutCubic(p);
    if (winAnim.isDraw) {
      c.fillStyle = "rgba(26,22,16," + (0.13 * e) + ")";
      c.fillRect(0, 0, cssSize, cssSize);
      return;
    }
    const line = winAnim.line;
    if (!line || !line.length) return;
    const mid = line[Math.floor(line.length / 2)];
    const cx = ptX(mid[0]), cy = ptY(mid[1]);
    const inner = spacing * 2.4;
    const outer = cssSize * 0.78;
    const g = c.createRadialGradient(cx, cy, inner, cx, cy, outer);
    g.addColorStop(0, "rgba(20,10,4,0)");
    g.addColorStop(0.52, "rgba(20,10,4," + (0.17 * e) + ")");
    g.addColorStop(1, "rgba(20,10,4," + (0.36 * e) + ")");
    c.fillStyle = g;
    c.fillRect(0, 0, cssSize, cssSize);
  }

  function drawWinRings(c, now) {
    if (!winAnim || winAnim.isDraw || reduceMotion) return;
    const line = winAnim.line;
    if (!line || !line.length) return;
    for (let i = 0; i < line.length; i++) {
      const start = winAnim.start + 80 + i * T.winRingDelay;
      const p = clamp01((now - start) / T.winRingDur);
      if (p <= 0 || p >= 1) continue;
      const e = easeOutCubic(p);
      const alpha = Math.sin(Math.PI * p);
      const r = spacing * (0.48 + 0.20 * e);
      c.save();
      c.globalAlpha = alpha * 0.95;
      c.shadowColor = "rgba(250,210,110,0.85)";
      c.shadowBlur = spacing * 0.5;
      c.strokeStyle = "rgba(255,228,142,0.95)";
      c.lineWidth = spacing * 0.055 * (1 - p * 0.35);
      c.beginPath();
      c.arc(ptX(line[i][0]), ptY(line[i][1]), r, 0, Math.PI * 2);
      c.stroke();
      c.restore();
    }
  }

  function strokePartial(c, points, progress, width, color, shadowBlur) {
    if (progress <= 0 || points.length < 2) return;
    let total = 0;
    const segs = [];
    for (let i = 1; i < points.length; i++) {
      const dx = points[i][0] - points[i - 1][0];
      const dy = points[i][1] - points[i - 1][1];
      const len = Math.hypot(dx, dy);
      segs.push(len);
      total += len;
    }
    let remain = total * progress;
    c.save();
    c.strokeStyle = color;
    c.lineWidth = width;
    c.lineCap = "round";
    c.lineJoin = "round";
    if (shadowBlur > 0) {
      c.shadowColor = color;
      c.shadowBlur = shadowBlur;
    }
    c.beginPath();
    c.moveTo(points[0][0], points[0][1]);
    for (let i = 1; i < points.length; i++) {
      const len = segs[i - 1];
      if (remain >= len) {
        c.lineTo(points[i][0], points[i][1]);
        remain -= len;
      } else {
        const t = len > 0 ? remain / len : 0;
        c.lineTo(
          points[i - 1][0] + (points[i][0] - points[i - 1][0]) * t,
          points[i - 1][1] + (points[i][1] - points[i - 1][1]) * t
        );
        break;
      }
    }
    c.stroke();
    c.restore();
  }

  function pointOnLine(points, t) {
    let total = 0;
    const segs = [];
    for (let i = 1; i < points.length; i++) {
      const len = Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
      segs.push(len);
      total += len;
    }
    let remain = total * clamp01(t);
    for (let i = 1; i < points.length; i++) {
      const len = segs[i - 1];
      if (remain <= len) {
        const k = len > 0 ? remain / len : 0;
        return [
          points[i - 1][0] + (points[i][0] - points[i - 1][0]) * k,
          points[i - 1][1] + (points[i][1] - points[i - 1][1]) * k
        ];
      }
      remain -= len;
    }
    return points[points.length - 1];
  }

  function drawWinLine(c, now) {
    if (!winAnim || winAnim.isDraw) return;
    const line = winAnim.line;
    if (!line || line.length < 2) return;
    const points = line.map(([x, y]) => [ptX(x), ptY(y)]);
    const p = reduceMotion ? 1 : clamp01((now - winAnim.start - T.winLineDelay) / T.winLineDur);
    if (p <= 0) return;

    strokePartial(c, points, p, spacing * 0.34, "rgba(255,198,80,0.13)", spacing * 1.05);
    strokePartial(c, points, p, spacing * 0.15, "rgba(255,214,105,0.30)", spacing * 0.75);
    strokePartial(c, points, p, spacing * 0.048, "rgba(255,236,165,0.95)", spacing * 0.5);
    strokePartial(c, points, p, spacing * 0.013, "rgba(255,250,225,0.55)", 0);

    if (p >= 1 && !reduceMotion) {
      const lineDone = winAnim.start + T.winLineDelay + T.winLineDur;
      const cycle = ((now - lineDone) / 2200) % 1;
      if (cycle > 0 && cycle < 1) {
        const pos = pointOnLine(points, cycle);
        c.save();
        c.globalAlpha = 0.85;
        const g = c.createRadialGradient(pos[0], pos[1], 0, pos[0], pos[1], spacing * 0.32);
        g.addColorStop(0, "rgba(255,252,230,0.98)");
        g.addColorStop(0.28, "rgba(255,226,140,0.80)");
        g.addColorStop(1, "rgba(255,214,110,0)");
        c.fillStyle = g;
        c.beginPath();
        c.arc(pos[0], pos[1], spacing * 0.32, 0, Math.PI * 2);
        c.fill();
        c.restore();
      }
    }
  }

  /* ============================================================
   * 主渲染循环
   * ============================================================ */
  function drawFrame(now) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssSize, cssSize);
    ctx.drawImage(boardLayer, 0, 0, cssSize, cssSize);

    if (!pending) drawHoverPreview(ctx);
    drawRestartFade(ctx, now);
    ctx.drawImage(stonesLayer, 0, 0, cssSize, cssSize);

    for (const drop of activeDrops.values()) drawDrop(ctx, drop, now);
    drawGhosts(ctx, now);

    drawPendingPreview(ctx, now);
    drawLastMarker(ctx, now);
    drawWinDim(ctx, now);
    drawWinRings(ctx, now);
    drawWinLine(ctx, now);
    drawRipples(ctx, now);
  }

  /* ============================================================
   * 尺寸、缓存与图层
   * ============================================================ */
  function sizeLayer(layer, context) {
    layer.width = Math.max(1, Math.round(cssSize * dpr));
    layer.height = Math.max(1, Math.round(cssSize * dpr));
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function drawBoardCache() {
    if (!cssSize) return;
    boardCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawBoard(boardCtx, cssSize);
  }

  function rebuildStones() {
    if (!cssSize) return;
    stonesCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    stonesCtx.clearRect(0, 0, cssSize, cssSize);
    for (const m of state.moves) {
      if (activeDrops.has(cellKey(m.x, m.y))) continue;
      drawPiece(stonesCtx, ptX(m.x), ptY(m.y), m.color);
    }
  }

  function onResize() {
    const w = boardWrap.clientWidth;
    if (!w) return;
    const size = Math.min(w, 640);
    const ndpr = Math.min(window.devicePixelRatio || 1, 2);
    if (Math.abs(size - cssSize) < 0.5 && ndpr === dpr) {
      positionAllSegs();
      return;
    }
    cssSize = size;
    dpr = ndpr;
    canvas.width = Math.max(1, Math.round(cssSize * dpr));
    canvas.height = Math.max(1, Math.round(cssSize * dpr));
    margin = Math.round(cssSize * 0.09);
    spacing = (cssSize - margin * 2) / 14;
    sizeLayer(boardLayer, boardCtx);
    sizeLayer(stonesLayer, stonesCtx);
    drawBoardCache();
    rebuildStones();
    positionAllSegs();
    requestRender();
  }

  function hasFastAnimation(now) {
    if (activeDrops.size || ripples.length || ghosts.length || restartFade) return true;
    if (prevMarker && now - prevMarker.start < T.markerFade) return true;
    if (hover.target > 0 && hover.alpha < 0.995) return true;
    if (hover.target === 0 && hover.alpha > 0.005) return true;
    if (Math.abs(hover.vx - hover.tx) > 0.2 || Math.abs(hover.vy - hover.ty) > 0.2) return true;
    if (winAnim && !winAnim.modalShown) return true;
    if (pending && !reduceMotion) return true;   // 待确认金圈脉冲
    return false;
  }

  function needsFrame(now) {
    if (hasFastAnimation(now)) return true;
    if (markerAnim && now < markerAnim.start + T.markerBreathUntil) return true;
    if (winAnim) {
      const limit = winAnim.isDraw ? 2400 : T.winGlintUntil;
      if (now - winAnim.start < limit) return true;
    }
    return false;
  }

  function updateVisuals(now, dt) {
    let cacheDirty = false;
    for (const [key, drop] of activeDrops) {
      if (now >= drop.start + T.dropTotal) {
        activeDrops.delete(key);
        cacheDirty = true;
      }
    }
    if (cacheDirty) rebuildStones();

    if (ripples.length) ripples = ripples.filter((r) => now < r.start + r.dur);
    if (ghosts.length) ghosts = ghosts.filter((g) => now < g.start + g.dur);
    if (restartFade && now >= restartFade.start + restartFade.dur) restartFade = null;
    if (prevMarker && now - prevMarker.start >= T.markerFade) prevMarker = null;

    const tauA = hover.target > 0 ? 55 : 78;
    hover.alpha += (hover.target - hover.alpha) * (1 - Math.exp(-dt / tauA));
    if (hover.target === 0 && hover.alpha < 0.005) hover.alpha = 0;
    if (hover.target > 0 && hover.alpha > 0.995) hover.alpha = 1;
    const kp = 1 - Math.exp(-dt / 46);
    hover.vx += (hover.tx - hover.vx) * kp;
    hover.vy += (hover.ty - hover.vy) * kp;

    updateWinTimeline(now);
  }

  function updateWinTimeline(now) {
    if (!winAnim) return;
    const elapsed = now - winAnim.start;
    const soundAt = reduceMotion ? 160 : T.winSoundDelay;
    const modalAt = reduceMotion ? 240 : T.winModalDelay;
    if (!winAnim.soundPlayed && elapsed >= soundAt) {
      winAnim.soundPlayed = true;
      if (winAnim.isDraw) WuziqiAudio.playDrawSound();
      else WuziqiAudio.playWinSound();
    }
    if (!winAnim.modalShown && elapsed >= modalAt) {
      winAnim.modalShown = true;
      showWinModal();
    }
  }

  function frame(now) {
    running = false;
    const dt = Math.min(48, Math.max(0, now - lastFrame));
    lastFrame = now;
    updateVisuals(now, dt);

    if (!dirty && !hasFastAnimation(now) && now - lastPaint < 33 && needsFrame(now)) {
      running = true;
      requestAnimationFrame(frame);
      return;
    }
    drawFrame(now);
    dirty = false;
    lastPaint = now;
    if (needsFrame(now)) {
      running = true;
      requestAnimationFrame(frame);
    }
  }

  function requestRender() {
    dirty = true;
    if (running) return;
    running = true;
    lastFrame = performance.now();
    requestAnimationFrame(frame);
  }

  /* ============================================================
   * 视觉动画入口
   * ============================================================ */
  function startDrop(x, y, color, start) {
    if (reduceMotion) {
      rebuildStones();
      return;
    }
    activeDrops.set(cellKey(x, y), { x, y, color, start });
    rebuildStones();
  }

  function startMarker(prev, next, at) {
    prevMarker = (!reduceMotion && prev) ? { x: prev.x, y: prev.y, start: at } : null;
    markerAnim = next
      ? { x: next.x, y: next.y, start: at - (reduceMotion ? T.markerDraw : 0) }
      : null;
  }

  function startRipple(x, y, at) {
    if (reduceMotion) return;
    ripples.push({ x, y, start: at, dur: T.ripple });
  }

  function startWin(color, line, at) {
    winAnim = {
      start: at,
      color,
      line: line.slice(),
      isDraw: false,
      soundPlayed: false,
      modalShown: false
    };
  }

  function startDraw(at) {
    winAnim = {
      start: at,
      color: 0,
      line: [],
      isDraw: true,
      soundPlayed: false,
      modalShown: false
    };
  }

  function clearHover() {
    hoverCell = null;
    hover.target = 0;
    canvas.style.cursor = "default";
    requestRender();
  }

  function setHover(cell) {
    if (!cell) {
      if (hoverCell || hover.target) clearHover();
      return;
    }
    if (hoverCell && hoverCell.x === cell.x && hoverCell.y === cell.y && hover.target > 0) return;
    const x = ptX(cell.x), y = ptY(cell.y);
    if (hover.alpha < 0.03) {
      hover.vx = x;
      hover.vy = y;
    }
    hover.tx = x;
    hover.ty = y;
    hover.x = cell.x;
    hover.y = cell.y;
    hover.target = 1;
    hoverCell = cell;
    canvas.style.cursor = "pointer";
    requestRender();
  }

  /* ============================================================
   * 触屏端落子前确认（非模态 pending，不改变棋局，不遮挡棋盘）
   * ============================================================ */
  function canAct() {
    if (state.mode === "online") {
      return online.active &&
             online.phase === "playing" &&
             online.canMove &&
             !online.pendingCell &&
             state.status === "playing";
    }
    return state.status === "playing" &&
           !state.busy &&
           (state.mode !== "pve" || state.turn === PLAYER);
  }

  function isLegalCell(x, y) {
    return inBounds(x, y) &&
           !!state.board[y] &&
           state.board[y][x] === 0 &&
           canAct();
  }

  function setPending(x, y, pointerType) {
    if (!isLegalCell(x, y)) { clearPending(); return; }
    pending = {
      x, y,
      color: state.turn,
      turnSnapshot: state.turn,
      modeSnapshot: state.mode,
      pointerType: pointerType || "touch",
      createdAt: performance.now()
    };
    clearHover();                 // 不和桌面 hover 预览叠加
    updatePendingBar();
    requestRender();
  }

  function clearPending() {
    if (!pending) return;
    pending = null;
    updatePendingBar();
    requestRender();
  }

  function updatePendingBar() {
    if (!pendingBar) return;
    if (!pending) {
      pendingBar.hidden = true;
      return;
    }
    pendingBar.hidden = false;
    const colorName = pending.color === BLACK ? "黑方" : "白方";
    const col = pending.x + 1;
    const row = pending.y + 1;
    pendingText.textContent = "目标：" + colorName + " · 第 " + col + " 列 · 第 " + row + " 行";
    pendingConfirm.setAttribute("aria-label", "在第 " + col + " 列第 " + row + " 行落子");
    pendingDot.className = "pending-dot " + (pending.color === BLACK ? "black" : "white");
  }

  function confirmPending() {
    if (!pending) return;
    const x = pending.x, y = pending.y, color = pending.color;

    // pending 可能已过期：真正执行前重新检查，不信任旧快照
    if (state.busy ||
        state.status !== "playing" ||
        !inBounds(x, y) ||
        !state.board[y] ||
        state.board[y][x] !== 0 ||
        state.turn !== color ||
        (state.mode === "pve" && state.turn !== PLAYER)) {
      clearPending();
      return;
    }

    clearPending();   // 先清幽灵，再落真实子
    placeAt(x, y);    // placeAt 内部再兜底检查一次；只走一次 applyMove
  }

  /* ============================================================
   * 游戏流程
   * ============================================================ */
  function applyMove(x, y, color) {
    clearPending();
    const now = performance.now();
    const prevLast = state.lastMove;
    state.board[y][x] = color;
    state.moves.push({ x, y, color });
    state.lastMove = { x, y };

    const impactAt = now + (reduceMotion ? 0 : T.dropFall);
    startDrop(x, y, color, now);
    startMarker(prevLast, { x, y }, impactAt);
    WuziqiAudio.playStoneSound(color, (impactAt - now) / 1000);
    startRipple(x, y, impactAt);
    clearHover();

    if (isWinAt(x, y, color)) {
      state.status = color === BLACK ? "blackWin" : "whiteWin";
      state.winner = color;
      state.winLine = findWinLine(color, { x, y });
      startWin(color, state.winLine, impactAt + 80);
    } else if (isFull()) {
      state.status = "draw";
      state.winLine = [];
      startDraw(impactAt + 80);
    } else {
      state.turn = other(color);
      if (state.mode === "pve" && state.turn === AI) {
        startAI(impactAt + T.aiThinkMin);
      }
    }

    updateStatus();
    requestRender();
  }

  function placeAt(x, y) {
    if (state.busy || state.status !== "playing") return;
    if (!inBounds(x, y) || state.board[y][x] !== 0) return;

    if (state.mode === "online") {
      if (!canAct() || !online.hooks.move) return;
      online.pendingCell = { x, y };
      updateStatus();
      requestRender();
      online.hooks.move(x, y);
      clearTimeout(online.pendingTimer);
      online.pendingTimer = setTimeout(() => {
        if (online.pendingCell) {
          online.pendingCell = null;
          updateStatus();
          requestRender();
        }
      }, 6000);
      return;
    }

    if (state.mode === "pve" && state.turn !== PLAYER) return;
    applyMove(x, y, state.turn);
  }

  function clearOnlinePending() {
    clearTimeout(online.pendingTimer);
    online.pendingTimer = 0;
    online.pendingCell = null;
    if (state.mode === "online") {
      online.canMove = !!(online.active && online.phase === "playing" &&
                          online.myColor && state.turn === online.myColor);
    }
    updateStatus();
    requestRender();
  }

  function undoMove() {
    clearPending();
    if (state.moves.length === 0) return;
    aiToken++;
    state.busy = false;

    const last = state.moves[state.moves.length - 1];
    let count = 1;
    if (state.mode === "pve" && last.color === AI) count = 2;
    const oldLast = state.lastMove;
    const removed = state.moves.splice(-count, count);
    for (const m of removed) {
      state.board[m.y][m.x] = 0;
      activeDrops.delete(cellKey(m.x, m.y));
    }

    const now = performance.now();
    if (!reduceMotion) {
      removed.slice().reverse().forEach((m, i) => {
        ghosts.push({ x: m.x, y: m.y, color: m.color, start: now + i * 35, dur: T.undo });
      });
    }

    winAnim = null;
    hideWinModal();
    state.status = "playing";
    state.winner = 0;
    state.winLine = [];
    state.lastMove = state.moves.length
      ? { x: state.moves[state.moves.length - 1].x, y: state.moves[state.moves.length - 1].y }
      : null;
    state.turn = state.moves.length
      ? other(state.moves[state.moves.length - 1].color)
      : BLACK;

    prevMarker = oldLast ? { x: oldLast.x, y: oldLast.y, start: now } : null;
    markerAnim = state.lastMove
      ? {
          x: state.lastMove.x,
          y: state.lastMove.y,
          start: now - (reduceMotion ? T.markerDraw : 0)
        }
      : null;

    rebuildStones();
    clearHover();
    updateStatus();
    updateButtons();
    requestRender();
  }

  function makeStonesSnapshot(moves) {
    const snap = document.createElement("canvas");
    snap.width = Math.max(1, Math.round(cssSize * dpr));
    snap.height = Math.max(1, Math.round(cssSize * dpr));
    const c = snap.getContext("2d");
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (const m of moves) drawPiece(c, ptX(m.x), ptY(m.y), m.color);
    return snap;
  }

  function restartGame(options) {
    const animate = !(options && options.animate === false) && !reduceMotion;
    clearPending();
    aiToken++;
    state.busy = false;
    hideWinModal();

    const now = performance.now();
    const oldMoves = state.moves.slice();
    if (animate && oldMoves.length) {
      restartFade = { canvas: makeStonesSnapshot(oldMoves), start: now, dur: T.restart };
    } else {
      restartFade = null;
    }

    activeDrops.clear();
    ripples = [];
    ghosts = [];
    winAnim = null;
    markerAnim = null;
    prevMarker = null;

    state.board = Array.from({ length: N }, () => new Array(N).fill(0));
    state.moves = [];
    state.turn = BLACK;
    state.status = "playing";
    state.winner = 0;
    state.winLine = [];
    state.lastMove = null;
    state.busy = false;

    clearHover();
    rebuildStones();
    updateStatus();
    updateButtons();
    requestRender();
    if (animate) playBoardSweep(120);
  }

  function setMode(mode) {
    if (state.mode === mode) return;
    state.mode = mode;
    updateSegmented(modeButtons, mode);
    restartGame({ animate: true });
  }

  function setDifficulty(d) {
    clearPending();
    state.difficulty = d;
    updateSegmented(diffButtons, d);
  }

  /* ============================================================
   * 联机模式：服务器下发状态，前端只负责绘制与请求
   * ============================================================ */
  function enterOnline(options) {
    const opts = options || {};
    online.active = true;
    online.myColor = opts.myColor === BLACK || opts.myColor === WHITE ? opts.myColor : 0;
    online.phase = opts.phase || "waiting";
    online.canMove = false;
    online.gameNo = 0;              // 首次同步强制重建棋盘
    online.pendingCell = null;
    clearTimeout(online.pendingTimer);
    online.pendingTimer = 0;
    state.mode = "online";
    hideWinModal();
    restartGame({ animate: false });
    updateStatus();
    requestRender();
  }

  function leaveOnline() {
    online.active = false;
    online.myColor = 0;
    online.phase = "waiting";
    online.canMove = false;
    online.gameNo = 0;
    online.pendingCell = null;
    clearTimeout(online.pendingTimer);
    online.pendingTimer = 0;
    state.mode = "pvp";
    updateSegmented(modeButtons, "pvp");
    hideWinModal();
    restartGame({ animate: false });
    updateStatus();
    requestRender();
  }

  /* ============================================================
   * 3D 场景适配层：只负责暂停/恢复与隐藏临时 UI
   * ============================================================ */
  function setSceneActive(active) {
    sceneActive = !!active;
    if (!sceneActive) {
      // 让已经排队的 AI 回调失效；如果正在思考，回到“等待恢复”状态
      aiToken++;
      clearPending();
      if (state.busy) {
        state.busy = false;
        updateStatus();
        requestRender();
      }
      if (winAnim) winAnim.modalShown = true;
      hideWinModal();
      return;
    }

    requestRender();
    if (state.mode === "pve" && state.turn === AI &&
        state.status === "playing" && !state.busy) {
      startAI(performance.now() + 260);
    }
  }

  function getSnapshot() {
    return {
      mode: state.mode,
      status: state.status,
      winner: state.winner,
      turn: state.turn,
      moves: state.moves.length,
      online: online.active,
      busy: state.busy
    };
  }

  function closeTransientUI() {
    clearPending();
    if (winAnim) winAnim.modalShown = true;
    hideWinModal();
  }

  function replayOnlineMoves(moves) {
    clearPending();
    activeDrops.clear();
    ripples = [];
    ghosts = [];
    restartFade = null;
    winAnim = null;
    markerAnim = null;
    prevMarker = null;
    hideWinModal();

    state.board = Array.from({ length: N }, () => new Array(N).fill(0));
    state.moves = [];
    for (const m of moves) {
      if (!inBounds(m.x, m.y)) continue;
      state.board[m.y][m.x] = m.color;
      state.moves.push({ x: m.x, y: m.y, color: m.color });
    }
    const last = state.moves[state.moves.length - 1] || null;
    state.lastMove = last ? { x: last.x, y: last.y } : null;
    state.status = "playing";
    state.winner = 0;
    state.winLine = [];
    if (last && !reduceMotion) {
      markerAnim = {
        x: last.x,
        y: last.y,
        start: performance.now() - T.markerDraw
      };
    }
    rebuildStones();
    clearHover();
    updateButtons();
    requestRender();
  }

  function syncOnline(room, info) {
    if (!room) return;
    const wanted = info && (info.myColor === BLACK || info.myColor === WHITE)
      ? info.myColor
      : (info && info.myColor === 0 ? 0 : online.myColor);
    if (!online.active) enterOnline({ myColor: wanted, phase: room.status });
    online.myColor = wanted;
    online.phase = room.status || "waiting";

    clearTimeout(online.pendingTimer);
    online.pendingTimer = 0;
    online.pendingCell = null;

    const moves = Array.isArray(room.moves) ? room.moves : [];
    const sameGame = online.gameNo === room.gameNo;
    const prefix = moves.length >= state.moves.length &&
      state.moves.every((m, i) => {
        const s = moves[i];
        return s && s.x === m.x && s.y === m.y && s.color === m.color;
      });
    online.gameNo = room.gameNo;

    if (!sameGame || !prefix) {
      replayOnlineMoves(moves);
    } else if (moves.length > state.moves.length) {
      for (const m of moves.slice(state.moves.length)) {
        applyMove(m.x, m.y, m.color);
      }
    }

    state.turn = room.turn === WHITE ? WHITE : BLACK;

    if (room.status === "ended") {
      state.status = room.winner === BLACK ? "blackWin" :
                     room.winner === WHITE ? "whiteWin" : "draw";
      state.winner = room.winner === BLACK || room.winner === WHITE ? room.winner : 0;
      state.winLine = Array.isArray(room.winLine) ? room.winLine.slice() : [];
      online.canMove = false;
      if (!winAnim) {
        const at = performance.now() - (reduceMotion ? 0 : Math.max(0, T.winModalDelay - 80));
        if (state.status === "draw") startDraw(at);
        else startWin(state.winner, state.winLine, at);
      } else {
        winAnim.line = state.winLine.slice();
      }
    } else {
      state.status = "playing";
      state.winner = 0;
      state.winLine = [];
      online.canMove = !!(online.myColor && room.status === "playing" &&
                          state.turn === online.myColor);
      hideWinModal();
    }

    updateStatus();
    requestRender();
  }

  function setOnlineHooks(hooks) {
    const h = hooks || {};
    if (typeof h.onMove === "function") online.hooks.move = h.onMove;
    if (typeof h.onRematch === "function") online.hooks.rematch = h.onRematch;
    if (typeof h.onLeave === "function") online.hooks.leave = h.onLeave;
  }

  function requestRematchOrRestart() {
    if (state.mode === "online" && online.active) {
      if (online.hooks.rematch) online.hooks.rematch();
      return;
    }
    hideWinModal();
    restartGame({ animate: true });
  }


  function updateSegmented(buttons, active) {
    for (const [key, btn] of Object.entries(buttons)) {
      btn.classList.toggle("active", key === active);
    }
    const first = Object.values(buttons)[0];
    if (first && first.parentElement) moveSegPill(first.parentElement, false);
  }

  function moveSegPill(seg, instant) {
    const active = seg.querySelector("button.active");
    const pill = seg.querySelector(".seg-pill");
    if (!active || !pill) return;
    const sr = seg.getBoundingClientRect();
    const br = active.getBoundingClientRect();
    const left = br.left - sr.left - seg.clientLeft;
    if (instant) {
      const prev = pill.style.transition;
      pill.style.transition = "none";
      pill.style.transform = "translateX(" + left + "px)";
      pill.style.width = br.width + "px";
      seg.classList.add("ready");
      void pill.offsetWidth;
      pill.style.transition = prev;
    } else {
      pill.style.transform = "translateX(" + left + "px)";
      pill.style.width = br.width + "px";
      seg.classList.add("ready");
    }
  }

  function positionAllSegs() {
    moveSegPill(modeSeg, true);
    moveSegPill(diffSeg, true);
  }

  function startAI(startAt) {
    if (!sceneActive) return;
    if (state.mode !== "pve" || state.turn !== AI || state.status !== "playing" || state.busy) return;
    clearPending();
    state.busy = true;
    updateStatus();
    requestRender();
    const token = ++aiToken;
    const wait = Math.max(0, startAt - performance.now());
    setTimeout(() => {
      if (token !== aiToken || !sceneActive || !state.busy || state.status !== "playing") return;
      const best = bestMove();
      state.busy = false;
      if (best) applyMove(best[0], best[1], AI);
      else {
        updateStatus();
        requestRender();
      }
    }, wait);
  }

  /* ============================================================
   * 状态栏、按钮、弹层
   * ============================================================ */
  function setStatusText(text) {
    if (statusText.textContent === text) return;
    if (statusText.getAnimations) {
      statusText.getAnimations().forEach((a) => a.cancel());
    }
    // 文字立即更新，避免后台标签页定时器被节流时停留在旧回合
    statusText.textContent = text;
    if (reduceMotion || typeof statusText.animate !== "function") return;
    statusText.animate(
      [
        { opacity: 0.35, transform: "translateY(3px)" },
        { opacity: 1, transform: "translateY(0)" }
      ],
      { duration: 220, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }
    );
  }

  function updateStatus() {
    let text, cls = "status";
    if (state.mode === "online" && online.active) {
      const colorName = (c) => (c === BLACK ? "黑方" : "白方");
      if (online.phase === "countdown") {
        text = "对局即将开始";
        cls += " black";
      } else if (online.phase === "waiting") {
        text = online.myColor ? "等待棋友入座…" : "观战中 · 等待开局";
        cls += " black";
      } else if (state.status === "blackWin" || state.status === "whiteWin" || state.status === "draw") {
        const winColor = state.status === "blackWin" ? BLACK : state.status === "whiteWin" ? WHITE : 0;
        if (!online.myColor) text = winColor ? colorName(winColor) + "获胜" : "平局";
        else if (!winColor) text = "平局";
        else if (winColor === online.myColor) text = "你赢了";
        else text = "对手获胜";
        cls += state.status === "blackWin" ? " win-black" :
               state.status === "whiteWin" ? " win-white" : " draw";
      } else {
        const turnName = colorName(state.turn);
        if (!online.myColor) text = "观战中 · 轮到" + turnName;
        else if (online.pendingCell) text = "落子确认中…";
        else if (state.turn === online.myColor) text = "轮到你落子 · " + turnName;
        else text = "等待对方落子 · " + turnName;
        cls += state.turn === BLACK ? " black" : " white";
      }
    } else if (state.status === "blackWin") { text = "黑方获胜"; cls += " win-black"; }
    else if (state.status === "whiteWin") { text = "白方获胜"; cls += " win-white"; }
    else if (state.status === "draw") { text = "平局"; cls += " draw"; }
    else {
      text = state.turn === BLACK ? "黑方回合" : "白方回合";
      cls += state.turn === BLACK ? " black" : " white";
    }
    statusEl.className = cls;
    setStatusText(text);
    const thinking = state.mode !== "online" && !!(state.busy && state.status === "playing");
    busyEl.classList.toggle("shown", thinking);
    boardWrap.classList.toggle("thinking", thinking);
    updateButtons();
  }

  function updateButtons() {
    undoBtn.disabled = state.mode === "online" || state.moves.length === 0;
  }

  function showWinModal() {
    clearPending();
    const st = state.status;
    let title;
    let sub;
    if (state.mode === "online" && online.active) {
      const winColor = st === "blackWin" ? BLACK : st === "whiteWin" ? WHITE : 0;
      if (!online.myColor) {
        title = winColor ? (winColor === BLACK ? "黑方获胜" : "白方获胜") : "平局";
        sub = "观战结束 · 可回到大厅，或等待下一局";
      } else if (!winColor) {
        title = "平局";
        sub = "棋逢对手 · 可与棋友再来一局";
      } else if (winColor === online.myColor) {
        title = "你赢了";
        sub = "五子连珠 · 漂亮的一局";
      } else {
        title = "对手获胜";
        sub = "胜负乃兵家常事 · 再来一局";
      }
    } else {
      title = st === "blackWin" ? "黑方获胜" :
              st === "whiteWin" ? "白方获胜" : "平局";
      sub = st === "draw" ? "棋盘已满 · 再来一局" : "五子连珠 · 漂亮的一局";
    }
    modalText.className = "modal-text" +
      (st === "draw" ? " draw" : st === "blackWin" ? " win-black" : " win-white");
    modalText.textContent = title;
    modalSub.textContent = sub;
    winModal.classList.add("shown");
    winModal.setAttribute("aria-hidden", "false");
    setTimeout(() => {
      if (winModal.classList.contains("shown")) {
        try { modalRestart.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
      }
    }, 460);
  }

  function hideWinModal() {
    clearPending();
    const hadFocus = winModal.contains(document.activeElement);
    winModal.classList.remove("shown");
    winModal.setAttribute("aria-hidden", "true");
    if (hadFocus) {
      try { restartBtn.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
    }
  }

  let sweepTimer = 0;
  function playBoardSweep(delay) {
    if (reduceMotion) return;
    clearTimeout(sweepTimer);
    sweepTimer = setTimeout(() => {
      if (reduceMotion) return;
      boardWrap.classList.remove("sweep");
      void boardWrap.offsetWidth;
      boardWrap.classList.add("sweep");
    }, delay || 0);
  }

  /* ============================================================
   * 输入
   * ============================================================ */
  function pointAt(e) {
    if (spacing <= 0 || !cssSize) return null;
    const r = canvas.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    const lx = (e.clientX - r.left) * (cssSize / r.width);
    const ly = (e.clientY - r.top) * (cssSize / r.height);
    const gx = Math.round((lx - margin) / spacing);
    const gy = Math.round((ly - margin) / spacing);
    if (gx < 0 || gx > 14 || gy < 0 || gy > 14) return null;
    return { x: gx, y: gy };
  }

  function isTouchPointer(e) {
    return e.pointerType === "touch" || e.pointerType === "pen";
  }

  // 桌面/鼠标保持原样；触屏/电容笔走 pending 确认，不直接落子。
  canvas.addEventListener("click", (e) => {
    if (performance.now() < suppressClickUntil) return;   // 防止合成 click 双触发
    if (isTouchPointer(e)) return;
    if (!finePointerQuery.matches) return;                 // 手机端不走直接落子
    const p = pointAt(e);
    if (p) placeAt(p.x, p.y);
  });

  // Pointer Events + tap/slop：第一下只选位，不 preventDefault 阻止滚动。
  canvas.addEventListener("pointerdown", (e) => {
    if (!e.isPrimary) return;
    if (!isTouchPointer(e)) return;
    touchTap = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      startTime: performance.now(),
      cancelled: false
    };
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  }, { passive: false });

  canvas.addEventListener("pointermove", (e) => {
    if (!touchTap || touchTap.id !== e.pointerId) return;
    if (Math.hypot(e.clientX - touchTap.x, e.clientY - touchTap.y) > 8) {
      touchTap.cancelled = true;   // 视为滚动/拖动，不选位
    }
  }, { passive: true });

  canvas.addEventListener("pointerup", (e) => {
    if (!touchTap || touchTap.id !== e.pointerId) return;
    const tap = touchTap;
    touchTap = null;
    try { canvas.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }

    if (tap.cancelled || performance.now() - tap.startTime > 350) return;
    const p = pointAt(e);
    if (!p) return;

    // 触屏端只选位，不落子
    setPending(p.x, p.y, e.pointerType);
    clearHover();
    suppressClickUntil = performance.now() + 500;
    e.preventDefault();            // 不让浏览器再合成一次 click
  }, { passive: false });

  canvas.addEventListener("pointercancel", (e) => {
    if (touchTap && touchTap.id === e.pointerId) touchTap = null;
    try { canvas.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  });

  canvas.addEventListener("mousemove", (e) => {
    if (!finePointerQuery.matches) return;
    const p = pointAt(e);
    const legal = !!(
      p &&
      state.status === "playing" &&
      !state.busy &&
      state.board[p.y][p.x] === 0 &&
      (state.mode !== "pve" || state.turn === PLAYER)
    );
    if (legal) setHover(p);
    else setHover(null);
  });

  canvas.addEventListener("mouseleave", () => setHover(null));

  /* ============================================================
   * 监听与初始化
   * ============================================================ */
  let resizeRaf = 0;
  if (window.ResizeObserver) {
    const ro = new ResizeObserver(() => {
      if (resizeRaf) return;
      resizeRaf = requestAnimationFrame(() => {
        resizeRaf = 0;
        onResize();
      });
    });
    ro.observe(boardWrap);
  }
  window.addEventListener("resize", onResize);

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      clearPending();                 // 页面隐藏时不保留待确认，回来不自动落子
      WuziqiAudio.onVisibilityChange(true);
    } else {
      lastFrame = performance.now();
      WuziqiAudio.onVisibilityChange(false);
      requestRender();
    }
  });

  const onMotionChange = (e) => {
    reduceMotion = e.matches;
    if (reduceMotion) {
      activeDrops.clear();
      ripples = [];
      ghosts = [];
      restartFade = null;
      if (markerAnim && markerAnim.start > performance.now()) {
        markerAnim.start = performance.now();
      }
      rebuildStones();
      requestRender();
    }
    requestRender();   // pending 金圈在 reduced-motion 下静态重绘
  };
  if (motionQuery.addEventListener) motionQuery.addEventListener("change", onMotionChange);
  else if (motionQuery.addListener) motionQuery.addListener(onMotionChange);

  pendingCancel.addEventListener("click", () => clearPending());
  pendingConfirm.addEventListener("click", () => confirmPending());
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && pending) {
      e.preventDefault();
      clearPending();
    }
  });

  modeButtons.pvp.addEventListener("click", () => setMode("pvp"));
  modeButtons.pve.addEventListener("click", () => setMode("pve"));
  Object.entries(diffButtons).forEach(([d, b]) =>
    b.addEventListener("click", () => setDifficulty(d)));
  undoBtn.addEventListener("click", undoMove);
  restartBtn.addEventListener("click", requestRematchOrRestart);
  modalRestart.addEventListener("click", requestRematchOrRestart);
  boardWrap.addEventListener("animationend", (e) => {
    if (e.animationName === "boardSweep") boardWrap.classList.remove("sweep");
  });

  onResize();
  updateSegmented(modeButtons, state.mode);
  updateSegmented(diffButtons, state.difficulty);
  soundToggle.checked = true;
  restartGame({ animate: false });
  playBoardSweep(650);
  WuziqiAudio.initUI();

  /* ============================================================
   * 对外 API：供 lobby.js 驱动联机模式
   * ============================================================ */
  window.WuziqiGame = {
    enterOnline,
    leaveOnline,
    syncOnline,
    setOnlineHooks,
    clearOnlinePending,
    setSceneActive,
    getSnapshot,
    closeTransientUI,
    enterLocal(mode) {
      leaveOnline();
      setMode(mode === "pve" ? "pve" : "pvp");
    },
    resize() {
      onResize();
      positionAllSegs();
      requestRender();
    },
    isOnline() {
      return online.active;
    }
  };
})();

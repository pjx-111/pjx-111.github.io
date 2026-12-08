"use strict";

/* ============================================================
 * 松风棋馆 · 房间与对局状态机
 * 服务端权威：座位、轮次、落子、判胜、观战、重连宽限
 * ============================================================ */

const N = 15;
const BLACK = 1;
const WHITE = 2;
const COUNTDOWN_MS = 3000;
const DISCONNECT_GRACE_MS = 60 * 1000;
const MAX_SPECTATORS = 20;
const MAX_ROOMS = 12;
const EMOTES = ["👍", "😂", "😮", "🎉", "🤔", "😭", "👏", "🍵"];
const EMOTE_COOLDOWN_MS = 1500;

const CHAT_MAX_LEN = 200;
const CHAT_HISTORY_MAX = 100;
const CHAT_RATE_WINDOW_MS = 10 * 1000;
const CHAT_RATE_PLAYER = 5;
const CHAT_RATE_SPECTATOR = 3;
const CHAT_MIN_INTERVAL_PLAYER_MS = 500;
const CHAT_MIN_INTERVAL_SPECTATOR_MS = 800;
const CHAT_DUPLICATE_MS = 5 * 1000;
const CHAT_ROOM_WINDOW_MS = 10 * 1000;
const CHAT_ROOM_LIMIT = 30;
const CHAT_SPECTATOR_SLOW_MS = 5 * 1000;

const FIXED_ROOMS = [
  { id: "songfeng", name: "松风", glyph: "松", desc: "临窗听松，手谈一局" },
  { id: "zhuying", name: "竹影", glyph: "竹", desc: "竹影扫阶，棋落无声" },
  { id: "tingyu", name: "听雨", glyph: "雨", desc: "檐下听雨，静候知音" },
  { id: "lanyue", name: "揽月", glyph: "月", desc: "推窗揽月，黑白争辉" },
  { id: "linxi", name: "临溪", glyph: "溪", desc: "溪畔煮茶，闲敲棋子" },
  { id: "wangyou", name: "忘忧", glyph: "忘", desc: "一局忘忧，不问更漏" }
];

const EXTRA_ROOMS = [
  { name: "问梅", glyph: "梅", desc: "梅下问棋，暗香盈袖" },
  { name: "拾光", glyph: "光", desc: "拾一段闲光，落一子从容" },
  { name: "卧云", glyph: "云", desc: "卧云听风，棋逢对手" },
  { name: "抱琴", glyph: "琴", desc: "携琴访友，以棋会心" },
  { name: "酌雪", glyph: "雪", desc: "煮雪烹茶，静待一局" },
  { name: "归舟", glyph: "舟", desc: "暮色归舟，灯下手谈" }
];

const DIRS = [[1, 0], [0, 1], [1, 1], [1, -1]];

function other(color) {
  return color === BLACK ? WHITE : BLACK;
}

function seatOfColor(color) {
  return color === BLACK ? "black" : "white";
}

function colorOfSeat(seat) {
  return seat === "black" ? BLACK : WHITE;
}

function emptyBoard() {
  return Array.from({ length: N }, () => new Array(N).fill(0));
}

function inBounds(x, y) {
  return Number.isInteger(x) && Number.isInteger(y) && x >= 0 && x < N && y >= 0 && y < N;
}

// 与前端一致：只取包含最后一手的连续五子
function findWinLine(board, x, y, color) {
  for (const [dx, dy] of DIRS) {
    const before = [];
    let cx = x - dx, cy = y - dy;
    while (inBounds(cx, cy) && board[cy][cx] === color) {
      before.unshift([cx, cy]);
      cx -= dx; cy -= dy;
    }
    const after = [];
    cx = x + dx; cy = y + dy;
    while (inBounds(cx, cy) && board[cy][cx] === color) {
      after.push([cx, cy]);
      cx += dx; cy += dy;
    }
    const line = before.concat([[x, y]], after);
    if (line.length >= 5) {
      const idx = before.length;
      const start = Math.max(0, Math.min(idx - 2, line.length - 5));
      return line.slice(start, start + 5);
    }
  }
  return [];
}

function sanitizeName(raw, fallback) {
  const base = String(raw == null ? "" : raw)
    .replace(/[\u0000-\u001f\u007f<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 12);
  return base || fallback || "无名棋客";
}

function sanitizeChatText(raw) {
  const base = String(raw == null ? "" : raw)
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!base) return "";
  return Array.from(base).slice(0, CHAT_MAX_LEN).join("");
}

function sanitizeClientId(raw) {
  const value = String(raw == null ? "" : raw);
  return /^[A-Za-z0-9_-]{1,64}$/.test(value) ? value : "";
}

class Lobby {
  /**
   * hub 由 server.js 注入：
   *   send(player, message)
   *   room(room, message)        // 房间内所有玩家和观战者
   *   lobby(message)             // 所有在线连接
   *   onlineCount()              // 大厅显示人数
   *   forget(player)             // 宽限到期后清理玩家索引
   */
  constructor(hub) {
    this.hub = hub;
    this.rooms = new Map();
    this.nextRoomNo = 1;
    for (const preset of FIXED_ROOMS) {
      this.rooms.set(preset.id, this.makeRoom(preset, false));
    }
  }

  /* ---------------- 房间构造与视图 ---------------- */

  makeRoom(preset, dynamic) {
    return {
      id: preset.id,
      name: preset.name,
      glyph: preset.glyph || "棋",
      desc: preset.desc || "灯下摆棋，静候来客",
      dynamic: !!dynamic,
      seats: { black: null, white: null },
      spectators: new Set(),
      status: "waiting",        // waiting | countdown | playing | ended
      moves: [],
      board: emptyBoard(),
      turn: BLACK,
      winner: 0,
      winLine: [],
      countdownEndsAt: 0,
      startedAt: 0,
      endedAt: 0,
      rematch: new Set(),
      gameNo: 0,
      chat: {
        seq: 0,
        messages: [],
        spectatorSlowUntil: 0
      },
      lastActive: Date.now()
    };
  }

  seatView(player) {
    if (!player) return null;
    return { id: player.id, name: player.name, online: !!player.online };
  }

  roomView(room) {
    return {
      id: room.id,
      name: room.name,
      glyph: room.glyph,
      desc: room.desc,
      dynamic: room.dynamic,
      status: room.status,
      black: this.seatView(room.seats.black),
      white: this.seatView(room.seats.white),
      spectators: room.spectators.size,
      spectatorsMax: MAX_SPECTATORS,
      turn: room.turn,
      winner: room.winner,
      winLine: room.winLine,
      moves: room.moves,
      gameNo: room.gameNo,
      countdownEndsAt: room.countdownEndsAt,
      startedAt: room.startedAt,
      endedAt: room.endedAt,
      rematch: {
        black: !!(room.seats.black && room.rematch.has(room.seats.black.id)),
        white: !!(room.seats.white && room.rematch.has(room.seats.white.id))
      },
      serverTime: Date.now()
    };
  }

  roomSummary(room) {
    return {
      id: room.id,
      name: room.name,
      glyph: room.glyph,
      desc: room.desc,
      dynamic: room.dynamic,
      status: room.status,
      black: this.seatView(room.seats.black),
      white: this.seatView(room.seats.white),
      spectators: room.spectators.size,
      spectatorsMax: MAX_SPECTATORS,
      turn: room.turn,
      winner: room.winner,
      moveCount: room.moves.length,
      countdownEndsAt: room.countdownEndsAt,
      gameNo: room.gameNo
    };
  }

  lobbyView() {
    const rooms = [];
    for (const preset of FIXED_ROOMS) {
      const room = this.rooms.get(preset.id);
      if (room) rooms.push(this.roomSummary(room));
    }
    for (const room of this.rooms.values()) {
      if (room.dynamic) rooms.push(this.roomSummary(room));
    }
    return {
      type: "lobby",
      rooms,
      online: this.hub.onlineCount(),
      maxRooms: MAX_ROOMS,
      serverTime: Date.now()
    };
  }

  youView(player) {
    return {
      id: player.id,
      name: player.name,
      roomId: player.roomId,
      seat: player.seat,
      watching: !!player.roomId && !player.seat
    };
  }

  /* ---------------- 广播 ---------------- */

  broadcast(room, extra) {
    room.lastActive = Date.now();
    this.hub.room(room, Object.assign({ type: "room", room: this.roomView(room) }, extra || {}));
    this.hub.lobby(this.lobbyView());
  }

  broadcastLobbyOnly() {
    this.hub.lobby(this.lobbyView());
  }

  sendError(player, message) {
    this.hub.send(player, { type: "error", message });
  }

  sendRoomState(player, room) {
    this.hub.send(player, {
      type: "joined",
      room: this.roomView(room),
      you: this.youView(player),
      serverTime: Date.now()
    });
    this.sendChatHistory(player, room);
  }

  sendWelcome(player) {
    this.hub.send(player, {
      type: "welcome",
      playerId: player.id,
      token: player.token,
      name: player.name,
      online: this.hub.onlineCount(),
      serverTime: Date.now()
    });
  }

  /* ---------------- 棋桌聊天 ---------------- */

  isRoomMember(room, player) {
    return room.seats.black === player ||
      room.seats.white === player ||
      room.spectators.has(player);
  }

  isSeated(room, player) {
    return !!(player.seat && room.seats[player.seat] === player);
  }

  chatHistory(room) {
    return room.chat.messages.slice(-CHAT_HISTORY_MAX);
  }

  sendChatHistory(player, room) {
    this.hub.send(player, {
      type: "chatHistory",
      roomId: room.id,
      messages: this.chatHistory(room),
      serverTime: Date.now()
    });
  }

  sendChatError(player, code, message, options) {
    const opts = options || {};
    const payload = { type: "chatError", code, message };
    if (opts.retryAfter > 0) payload.retryAfter = Math.ceil(opts.retryAfter);
    if (opts.clientId) payload.clientId = opts.clientId;
    this.hub.send(player, payload);
  }

  chat(player, rawText, rawClientId) {
    const clientId = sanitizeClientId(rawClientId);
    const room = this.rooms.get(player.roomId);
    if (!room) {
      this.sendChatError(player, "not_in_room", "请先进入一张棋桌", { clientId });
      return false;
    }
    if (!this.isRoomMember(room, player)) {
      this.sendChatError(player, "not_member", "你不在这个房间里", { clientId });
      return false;
    }

    const text = sanitizeChatText(rawText);
    if (!text) {
      this.sendChatError(player, "empty", "消息不能为空", { clientId });
      return false;
    }

    const seated = this.isSeated(room, player);
    const now = Date.now();
    const limit = seated ? CHAT_RATE_PLAYER : CHAT_RATE_SPECTATOR;

    if (!player.chatWindowStart || now - player.chatWindowStart >= CHAT_RATE_WINDOW_MS) {
      player.chatWindowStart = now;
      player.chatCount = 0;
    }
    if (player.chatCount >= limit) {
      const retryAfter = player.chatWindowStart + CHAT_RATE_WINDOW_MS - now;
      this.sendChatError(player, "rate_limited", "说得太快了，稍等一下", { retryAfter, clientId });
      return false;
    }

    const minInterval = seated ? CHAT_MIN_INTERVAL_PLAYER_MS : CHAT_MIN_INTERVAL_SPECTATOR_MS;
    if (player.lastChatAt && now - player.lastChatAt < minInterval) {
      this.sendChatError(player, "rate_limited", "慢一点，稍后再发", {
        retryAfter: minInterval - (now - player.lastChatAt),
        clientId
      });
      return false;
    }

    if (player.lastChatText && player.lastChatText === text &&
        now - player.lastChatTextAt < CHAT_DUPLICATE_MS) {
      this.sendChatError(player, "duplicate", "相同内容不要连续发送", {
        retryAfter: CHAT_DUPLICATE_MS - (now - player.lastChatTextAt),
        clientId
      });
      return false;
    }

    // 观战席更严格：全房间消息过快时，先让观战者休息，棋手不受影响。
    if (!seated) {
      if (room.chat.spectatorSlowUntil > now) {
        this.sendChatError(player, "room_busy", "本桌消息较多，观战席稍作休息", {
          retryAfter: room.chat.spectatorSlowUntil - now,
          clientId
        });
        return false;
      }

      let recent = 0;
      for (let i = room.chat.messages.length - 1; i >= 0; i--) {
        if (room.chat.messages[i].at < now - CHAT_ROOM_WINDOW_MS) break;
        recent += 1;
      }
      if (recent >= CHAT_ROOM_LIMIT) {
        room.chat.spectatorSlowUntil = now + CHAT_SPECTATOR_SLOW_MS;
        this.sendChatError(player, "room_busy", "本桌消息较多，观战席稍作休息", {
          retryAfter: CHAT_SPECTATOR_SLOW_MS,
          clientId
        });
        return false;
      }
    }

    room.chat.seq += 1;
    const message = {
      seq: room.chat.seq,
      id: room.id + ":" + room.chat.seq,
      playerId: player.id,
      name: player.name,
      seat: seated ? player.seat : null,
      role: seated ? "player" : "spectator",
      text,
      at: now
    };
    if (clientId) message.clientId = clientId;

    room.chat.messages.push(message);
    if (room.chat.messages.length > CHAT_HISTORY_MAX) {
      room.chat.messages.splice(0, room.chat.messages.length - CHAT_HISTORY_MAX);
    }

    player.chatCount += 1;
    player.lastChatAt = now;
    player.lastChatText = text;
    player.lastChatTextAt = now;
    room.lastActive = now;

    // 只发给本房间的座位玩家和观战者，绝不进入大厅广播。
    this.hub.room(room, { type: "chat", roomId: room.id, message });
    return true;
  }

  clearChat(room) {
    if (!room || !room.chat) return;
    room.chat.seq = 0;
    room.chat.messages = [];
    room.chat.spectatorSlowUntil = 0;
  }

  clearChatIfEmpty(room) {
    if (!room) return;
    if (!room.seats.black && !room.seats.white && room.spectators.size === 0) {
      this.clearChat(room);
    }
  }

  /* ---------------- 进出房间 ---------------- */

  enterRoom(player, roomId) {
    const room = this.rooms.get(String(roomId || ""));
    if (!room) {
      this.sendError(player, "这张棋桌已经收起了");
      return null;
    }
    if (player.roomId === room.id) {
      this.sendRoomState(player, room);
      return room;
    }
    if (player.roomId) this.leaveRoom(player, { silent: true });

    player.roomId = room.id;
    player.seat = null;
    player.role = "watching";
    room.spectators.add(player);
    this.sendRoomState(player, room);
    this.broadcast(room);
    return room;
  }

  leaveRoom(player, options) {
    const opts = options || {};
    const room = this.rooms.get(player.roomId);
    if (!room) {
      player.roomId = null;
      player.seat = null;
      if (!opts.silent) this.hub.send(player, { type: "left" });
      return;
    }

    if (player.seat) this.releaseSeat(room, player, "leave");
    room.spectators.delete(player);
    this.clearChatIfEmpty(room);
    player.roomId = null;
    player.seat = null;
    player.role = "idle";

    if (!opts.silent) this.hub.send(player, { type: "left" });
    this.broadcast(room);
  }

  sit(player, wantedSeat) {
    if (!player.roomId) {
      this.sendError(player, "请先进入一张棋桌");
      return false;
    }
    const room = this.rooms.get(player.roomId);
    if (!room) return false;
    if (player.seat) {
      this.sendError(player, "你已经在座位上了");
      return false;
    }
    if (room.status !== "waiting") {
      this.sendError(player, "对局正在进行，请稍后再入座");
      return false;
    }

    let seat = wantedSeat === "white" ? "white" : wantedSeat === "black" ? "black" : null;
    if (seat && room.seats[seat]) {
      seat = null;
    }
    if (!seat) {
      if (!room.seats.black) seat = "black";
      else if (!room.seats.white) seat = "white";
    }
    if (!seat) {
      this.sendError(player, "两个座位都有人了，可以先观战");
      return false;
    }

    room.spectators.delete(player);
    room.seats[seat] = player;
    player.seat = seat;
    player.role = "seated";
    this.maybeStart(room);
    this.broadcast(room);
    return true;
  }

  stand(player) {
    const room = this.rooms.get(player.roomId);
    if (!room || !player.seat) return;
    if (room.status === "playing") {
      this.sendError(player, "对局进行中，退出棋局会判负");
      return;
    }
    this.releaseSeat(room, player, "stand");
    if (!room.spectators.has(player)) room.spectators.add(player);
    player.role = "watching";
    this.broadcast(room);
  }

  quickSit(player) {
    if (player.seat) return;
    // 优先补满只有一个人的桌子，避免人人独坐
    const candidates = [];
    for (const room of this.rooms.values()) {
      if (room.status !== "waiting") continue;
      const empty = !room.seats.black || !room.seats.white;
      if (!empty) continue;
      const seated = (room.seats.black ? 1 : 0) + (room.seats.white ? 1 : 0);
      candidates.push({ room, seated, spectators: room.spectators.size });
    }
    candidates.sort((a, b) => b.seated - a.seated || b.spectators - a.spectators);
    let room = candidates.length ? candidates[0].room : null;
    if (!room && this.rooms.size < MAX_ROOMS) room = this.createRoom();
    if (!room) {
      // 所有桌子都在对局，先找一张能观战的
      room = this.findWatchableRoom();
      if (room) {
        this.enterRoom(player, room.id);
        this.sendError(player, "暂时没有空座，先在这张桌子观战吧");
      } else {
        this.sendError(player, "棋馆满座，稍等片刻再来");
      }
      return;
    }
    if (player.roomId !== room.id) this.enterRoom(player, room.id);
    if (player.roomId === room.id) this.sit(player, null);
  }

  quickWatch(player) {
    const room = this.findWatchableRoom();
    if (!room) {
      this.sendError(player, "暂时没有可观战的棋桌");
      return;
    }
    this.enterRoom(player, room.id);
  }

  findWatchableRoom() {
    const all = [];
    for (const room of this.rooms.values()) {
      if (room.spectators.size < MAX_SPECTATORS) {
        all.push(room);
      }
    }
    all.sort((a, b) => {
      const rank = (r) => r.status === "playing" ? 0 : r.status === "countdown" ? 1 : 2;
      return rank(a) - rank(b) || b.moves.length - a.moves.length;
    });
    return all[0] || null;
  }

  createRoom() {
    if (this.rooms.size >= MAX_ROOMS) return null;
    const used = new Set([...this.rooms.values()].map((r) => r.name));
    const preset = EXTRA_ROOMS.find((p) => !used.has(p.name));
    if (!preset) return null;
    const id = "extra-" + (this.nextRoomNo++);
    const room = this.makeRoom({ id, ...preset }, true);
    this.rooms.set(id, room);
    this.broadcastLobbyOnly();
    return room;
  }

  /* ---------------- 对局流程 ---------------- */

  maybeStart(room) {
    if (room.status !== "waiting") return;
    const b = room.seats.black, w = room.seats.white;
    if (b && w && b.online && w.online) this.startCountdown(room);
  }

  startCountdown(room) {
    room.status = "countdown";
    room.moves = [];
    room.board = emptyBoard();
    room.turn = BLACK;
    room.winner = 0;
    room.winLine = [];
    room.rematch.clear();
    room.countdownEndsAt = Date.now() + COUNTDOWN_MS;
    room.startedAt = 0;
    room.endedAt = 0;
    room.gameNo += 1;
    this.broadcast(room);
  }

  cancelCountdown(room) {
    if (room.status !== "countdown") return;
    room.status = "waiting";
    room.countdownEndsAt = 0;
    this.broadcast(room);
  }

  move(player, x, y) {
    const room = this.rooms.get(player.roomId);
    if (!room || !player.seat) {
      this.sendError(player, "你还没有入座");
      return;
    }
    if (room.status !== "playing") {
      this.sendError(player, "现在还不能落子");
      return;
    }
    if (colorOfSeat(player.seat) !== room.turn) {
      this.sendError(player, "还没轮到你");
      return;
    }
    if (!inBounds(x, y) || room.board[y][x] !== 0) {
      this.sendError(player, "这个位置不能落子");
      return;
    }

    const color = room.turn;
    room.board[y][x] = color;
    room.moves.push({ x, y, color });

    const line = findWinLine(room.board, x, y, color);
    if (line.length) {
      room.status = "ended";
      room.winner = color;
      room.winLine = line;
      room.endedAt = Date.now();
      room.rematch.clear();
    } else if (room.moves.length >= N * N) {
      room.status = "ended";
      room.winner = 0;
      room.winLine = [];
      room.endedAt = Date.now();
      room.rematch.clear();
    } else {
      room.turn = other(color);
    }

    this.broadcast(room);
  }

  rematch(player) {
    const room = this.rooms.get(player.roomId);
    if (!room || !player.seat) {
      this.sendError(player, "只有对局双方可以约下一局");
      return;
    }
    if (room.status !== "ended") {
      this.sendError(player, "本局还没结束");
      return;
    }
    if (!room.seats.black || !room.seats.white) {
      this.sendError(player, "座位空缺，等待新的棋友");
      return;
    }

    room.rematch.add(player.id);
    const bothReady = room.rematch.has(room.seats.black.id) && room.rematch.has(room.seats.white.id);
    if (bothReady) {
      // 再来一局交换黑白
      const oldBlack = room.seats.black;
      room.seats.black = room.seats.white;
      room.seats.white = oldBlack;
      const b = room.seats.black, w = room.seats.white;
      b.seat = "black";
      w.seat = "white";
      this.startCountdown(room);
    } else {
      this.broadcast(room, {
        type: "room",
        room: this.roomView(room),
        notice: player.name + " 想再来一局"
      });
    }
  }

  /* ---------------- 旁观、表情、断线 ---------------- */

  spectate(player) {
    if (!player.roomId) return;
    if (player.seat) {
      if (this.rooms.get(player.roomId) && this.rooms.get(player.roomId).status === "playing") {
        this.sendError(player, "对局进行中，退出座位会判负");
        return;
      }
      this.stand(player);
    }
    player.role = "watching";
  }

  emote(player, emoji) {
    if (!EMOTES.includes(emoji)) return;
    const room = this.rooms.get(player.roomId);
    if (!room) return;
    const now = Date.now();
    if (player.lastEmoteAt && now - player.lastEmoteAt < EMOTE_COOLDOWN_MS) return;
    player.lastEmoteAt = now;
    this.hub.room(room, {
      type: "emote",
      emoji,
      playerId: player.id,
      name: player.name,
      seat: player.seat || null,
      at: now
    });
  }

  handleDisconnect(player) {
    player.online = false;
    player.offlineSince = Date.now();
    const room = this.rooms.get(player.roomId);
    if (!room) return;

    if (player.seat) {
      if (room.status === "countdown") this.cancelCountdown(room);
      this.broadcast(room);
      return;
    }

    // 观战者掉线不保留
    room.spectators.delete(player);
    this.clearChatIfEmpty(room);
    player.roomId = null;
    this.broadcast(room);
  }

  handleReconnect(player) {
    player.online = true;
    player.offlineSince = 0;
    const room = this.rooms.get(player.roomId);
    if (room) {
      if (player.seat && !room.seats[player.seat]) room.seats[player.seat] = player;
      if (!player.seat) room.spectators.add(player);
      this.sendRoomState(player, room);
      this.maybeStart(room);
      this.broadcast(room);
    } else {
      this.broadcastLobbyOnly();
    }
  }

  /* ---------------- 释放座位 / 强制离场 ---------------- */

  releaseSeat(room, player, reason) {
    if (!player.seat) return;
    const seat = player.seat;
    if (room.seats[seat] === player) room.seats[seat] = null;
    player.seat = null;
    const opponent = room.seats[other(seat)];

    if (room.status === "countdown") {
      room.status = "waiting";
      room.countdownEndsAt = 0;
    }

    if (room.status === "playing") {
      // 中途离开视为认输：对手获胜，棋桌回到等待
      if (opponent) {
        const msg = reason === "disconnect"
          ? player.name + " 掉线超时，你获胜了"
          : player.name + " 离开了棋局，你获胜了";
        this.hub.room(room, { type: "toast", text: msg, kind: "win" });
      }
      this.resetForWaiting(room);
    }

    if (room.status === "ended") {
      this.resetForWaiting(room);
    }

    if (opponent) opponent.role = "seated";
    room.lastActive = Date.now();
  }

  resetForWaiting(room) {
    room.status = "waiting";
    room.moves = [];
    room.board = emptyBoard();
    room.turn = BLACK;
    room.winner = 0;
    room.winLine = [];
    room.rematch.clear();
    room.countdownEndsAt = 0;
    room.startedAt = 0;
    room.endedAt = 0;
  }

  forceDrop(player) {
    const room = this.rooms.get(player.roomId);
    if (room) {
      if (player.seat) this.releaseSeat(room, player, "disconnect");
      room.spectators.delete(player);
      this.clearChatIfEmpty(room);
      player.roomId = null;
      player.seat = null;
      player.role = "idle";
      this.broadcast(room);
    }
    this.hub.forget(player);
  }

  /* ---------------- 心跳检查 ---------------- */

  tick() {
    const now = Date.now();
    let lobbyDirty = false;

    for (const room of this.rooms.values()) {
      if (room.status === "countdown" && room.countdownEndsAt) {
        if (now >= room.countdownEndsAt) {
          const b = room.seats.black, w = room.seats.white;
          if (b && w && b.online && w.online) {
            room.status = "playing";
            room.countdownEndsAt = 0;
            room.startedAt = now;
          } else {
            room.status = "waiting";
            room.countdownEndsAt = 0;
          }
          this.hub.room(room, { type: "room", room: this.roomView(room) });
          lobbyDirty = true;
        }
      }

      // 掉线宽限到期
      for (const seat of ["black", "white"]) {
        const p = room.seats[seat];
        if (p && !p.online && p.offlineSince && now - p.offlineSince > DISCONNECT_GRACE_MS) {
          this.forceDrop(p);
        }
      }

      // 清理长时间空置的临时桌
      if (room.dynamic && !room.seats.black && !room.seats.white &&
          room.spectators.size === 0 && now - room.lastActive > 10 * 60 * 1000) {
        this.rooms.delete(room.id);
        lobbyDirty = true;
      }
    }

    if (lobbyDirty) this.broadcastLobbyOnly();
  }
}

module.exports = {
  Lobby,
  N,
  BLACK,
  WHITE,
  COUNTDOWN_MS,
  DISCONNECT_GRACE_MS,
  MAX_SPECTATORS,
  MAX_ROOMS,
  EMOTES,
  FIXED_ROOMS,
  CHAT_MAX_LEN,
  CHAT_HISTORY_MAX,
  CHAT_RATE_PLAYER,
  CHAT_RATE_SPECTATOR,
  CHAT_ROOM_LIMIT,
  sanitizeName,
  sanitizeChatText,
  sanitizeClientId
};

"use strict";

/* ============================================================
 * 松风棋馆 · HTTP 静态服务 + WebSocket 大厅入口
 * 本地：node server.js  然后访问 http://localhost:3000
 * ============================================================ */

const path = require("path");
const http = require("http");
const crypto = require("crypto");
const express = require("express");
const { WebSocketServer, WebSocket } = require("ws");
const { Lobby, sanitizeName } = require("./rooms");

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || "0.0.0.0";
const ROOT = path.resolve(__dirname, "..");
const TOKEN_RE = /^[a-f0-9]{32}$/;

const app = express();
app.disable("x-powered-by");

app.get("/healthz", (req, res) => {
  res.json({
    ok: true,
    online: connected.size,
    rooms: lobby ? lobby.rooms.size : 0,
    uptime: Math.round(process.uptime()),
    now: Date.now()
  });
});

// 不通过 HTTP 暴露服务端源码
app.use("/server", (req, res) => res.status(404).end());
app.use(express.static(ROOT, {
  index: "index.html",
  extensions: ["html"],
  setHeaders(res, filePath) {
    if (filePath.endsWith(".html")) {
      res.setHeader("Cache-Control", "no-cache");
    } else {
      res.setHeader("Cache-Control", "public, max-age=3600");
    }
  }
}));
app.get("*", (req, res) => {
  res.status(404).send("未找到页面");
});

const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });

server.on("upgrade", (req, socket, head) => {
  let pathname = "/";
  try {
    pathname = new URL(req.url, "http://localhost").pathname;
  } catch (e) { /* ignore */ }
  if (pathname !== "/ws") {
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    wss.emit("connection", ws, req);
  });
});

/* ---------------- 在线玩家索引 ---------------- */

const connected = new Set();      // 已完成 hello 的在线玩家
const players = new Map();        // id -> player
const tokens = new Map();         // token -> player

function playerByToken(token) {
  if (!token) return null;
  return tokens.get(String(token)) || null;
}

function makePlayer(name, token) {
  const id = "p_" + crypto.randomBytes(8).toString("hex");
  const finalToken = TOKEN_RE.test(String(token || ""))
    ? String(token)
    : crypto.randomBytes(16).toString("hex");
  return {
    id,
    token: finalToken,
    name: sanitizeName(name, "无名棋客"),
    ws: null,
    roomId: null,
    seat: null,
    role: "idle",
    online: true,
    offlineSince: 0,
    lastEmoteAt: 0,
    chatWindowStart: 0,
    chatCount: 0,
    lastChatAt: 0,
    lastChatText: "",
    lastChatTextAt: 0
  };
}

function rememberPlayer(player) {
  players.set(player.id, player);
  tokens.set(player.token, player);
}

const hub = {
  send(player, message) {
    const ws = player && player.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    try {
      ws.send(JSON.stringify(message));
    } catch (e) {
      console.error("[ws] 发送失败", e.message);
    }
  },

  room(room, message) {
    const targets = new Set();
    if (room.seats.black) targets.add(room.seats.black);
    if (room.seats.white) targets.add(room.seats.white);
    for (const s of room.spectators) targets.add(s);
    for (const p of targets) hub.send(p, message);
  },

  lobby(message) {
    for (const p of connected) hub.send(p, message);
  },

  onlineCount() {
    return connected.size;
  },

  forget(player) {
    if (!player) return;
    tokens.delete(player.token);
    players.delete(player.id);
    connected.delete(player);
    player.ws = null;
  }
};

const lobby = new Lobby(hub);

/* ---------------- WebSocket 连接 ---------------- */

const MESSAGE_LIMIT = 40;          // 每 10 秒最多消息数
const MESSAGE_WINDOW_MS = 10000;

wss.on("connection", (ws) => {
  ws.isAlive = true;
  ws.player = null;
  ws.helloDone = false;
  ws.msgCount = 0;
  ws.msgWindowStart = Date.now();

  const helloTimer = setTimeout(() => {
    if (!ws.helloDone) {
      try { ws.close(4000, "hello timeout"); } catch (e) { /* ignore */ }
    }
  }, 10000);

  ws.on("pong", () => { ws.isAlive = true; });

  ws.on("message", (raw) => {
    const now = Date.now();
    if (now - ws.msgWindowStart > MESSAGE_WINDOW_MS) {
      ws.msgWindowStart = now;
      ws.msgCount = 0;
    }
    ws.msgCount += 1;
    if (ws.msgCount > MESSAGE_LIMIT) {
      try { ws.close(4008, "too many messages"); } catch (e) { /* ignore */ }
      return;
    }

    let msg;
    try {
      msg = JSON.parse(String(raw));
    } catch (e) {
      hub.send(ws.player, { type: "error", message: "消息格式不正确" });
      return;
    }
    if (!msg || typeof msg.type !== "string") return;

    if (!ws.helloDone) {
      if (msg.type !== "hello") {
        hub.send(ws.player, { type: "error", message: "请先报到" });
        return;
      }
      clearTimeout(helloTimer);
      ws.helloDone = true;
      handleHello(ws, msg);
      return;
    }

    handleMessage(ws.player, msg);
  });

  ws.on("close", () => {
    clearTimeout(helloTimer);
    const player = ws.player;
    if (!player || player.ws !== ws) return;

    player.ws = null;
    player.online = false;
    connected.delete(player);
    lobby.handleDisconnect(player);

    // 有座位的玩家保留 60 秒等待重连，其余直接清理
    const room = player.roomId ? lobby.rooms.get(player.roomId) : null;
    const keep = !!(room && player.seat && room.seats[player.seat] === player);
    if (!keep) hub.forget(player);

    hub.lobby(lobby.lobbyView());
  });

  ws.on("error", (err) => {
    console.error("[ws] 连接错误", err.message);
  });
});

function handleHello(ws, msg) {
  const rawToken = msg.token ? String(msg.token) : "";
  const token = TOKEN_RE.test(rawToken) ? rawToken : "";
  const existing = playerByToken(token);
  let player = null;

  // 同一 token 只保留一个活跃连接：新窗口或页面刷新直接接管旧连接。
  // 不能因为旧连接还挂着就另建玩家，否则会出现同名的“幽灵座位”。
  if (existing && players.has(existing.id)) {
    player = existing;
    const oldWs = player.ws;

    player.online = true;
    player.offlineSince = 0;
    player.ws = ws;
    if (typeof msg.name === "string" && msg.name.trim()) {
      player.name = sanitizeName(msg.name, player.name);
    }
    rememberPlayer(player);
    connected.add(player);
    ws.player = player;

    if (oldWs && oldWs !== ws) {
      // 先摘掉旧连接，确保它的 close 事件不会把刚接管的玩家标记为离线。
      oldWs.player = null;
      try { oldWs.close(4001, "replaced by new connection"); } catch (e) { /* ignore */ }
    }

    lobby.sendWelcome(player);
    lobby.handleReconnect(player);
    hub.lobby(lobby.lobbyView());
    return;
  }

  player = makePlayer(msg.name, token);
  player.ws = ws;
  rememberPlayer(player);
  connected.add(player);
  ws.player = player;
  lobby.sendWelcome(player);
  hub.lobby(lobby.lobbyView());
}

function handleMessage(player, msg) {
  if (!player) return;
  switch (msg.type) {
    case "setName": {
      const name = sanitizeName(msg.name, player.name);
      if (name === player.name) return;
      player.name = name;
      const room = player.roomId ? lobby.rooms.get(player.roomId) : null;
      if (room) {
        lobby.broadcast(room);
      } else {
        hub.send(player, { type: "renamed", name });
        hub.lobby(lobby.lobbyView());
      }
      return;
    }

    case "lobby":
      hub.send(player, lobby.lobbyView());
      return;

    case "enterRoom":
      lobby.enterRoom(player, msg.roomId);
      return;

    case "leaveRoom":
      lobby.leaveRoom(player);
      return;

    case "sit":
      lobby.sit(player, msg.seat);
      return;

    case "stand":
      lobby.stand(player);
      return;

    case "spectate":
      lobby.spectate(player);
      return;

    case "quickSit":
      lobby.quickSit(player);
      return;

    case "quickWatch":
      lobby.quickWatch(player);
      return;

    case "createRoom": {
      const room = lobby.createRoom();
      if (!room) {
        hub.send(player, { type: "error", message: "棋馆最多 12 张桌子，暂时开不了新桌" });
        return;
      }
      hub.send(player, { type: "created", roomId: room.id });
      lobby.enterRoom(player, room.id);
      if (msg.sit) lobby.sit(player, msg.seat);
      return;
    }

    case "move":
      lobby.move(player, Number(msg.x), Number(msg.y));
      return;

    case "rematch":
      lobby.rematch(player);
      return;

    case "emote":
      lobby.emote(player, String(msg.emoji || ""));
      return;

    case "chatSend":
      lobby.chat(player, msg.text, msg.clientId);
      return;

    case "ping":
      hub.send(player, { type: "pong", now: Date.now() });
      return;

    default:
      hub.send(player, { type: "error", message: "未知指令：" + msg.type });
  }
}

/* ---------------- 心跳与大堂定时器 ---------------- */

const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) {
      try { ws.terminate(); } catch (e) { /* ignore */ }
      continue;
    }
    ws.isAlive = false;
    try { ws.ping(); } catch (e) { /* ignore */ }
  }
}, 30000);

const lobbyTick = setInterval(() => {
  try { lobby.tick(); } catch (e) { console.error("[lobby] tick 出错", e); }
}, 1000);

server.listen(PORT, HOST, () => {
  console.log("");
  console.log("  松风棋馆已开门");
  console.log("  本机访问：http://localhost:" + PORT);
  console.log("  WebSocket：ws://localhost:" + PORT + "/ws");
  console.log("  健康检查：http://localhost:" + PORT + "/healthz");
  console.log("");
});

function shutdown() {
  console.log("\n正在收馆…");
  clearInterval(heartbeat);
  clearInterval(lobbyTick);
  for (const ws of wss.clients) {
    try { ws.close(1001, "server shutdown"); } catch (e) { /* ignore */ }
  }
  wss.close();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

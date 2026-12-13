(function () {
  "use strict";

  /* ============================================================
   * 松风棋馆 · 大厅与联机客户端
   * 大厅只负责房间信息与 WebSocket；棋盘由 game.js 绘制
   * ============================================================ */

  const NAME_KEY = "wuziqi.lobby.name";
  const TOKEN_KEY = "wuziqi.lobby.token";
  const TOKEN_RE = /^[a-f0-9]{32}$/;
  const DEFAULT_NAME = "无名棋客";
  const MAX_FEED = 7;

  const state = {
    view: "lobby",            // lobby | online | local
    name: "",
    token: "",
    tokenReady: false,
    tokenElection: false,
    playerId: "",
    pendingName: "",
    ws: null,
    connected: false,
    welcomed: false,
    superseded: false,        // 同一身份已在另一个窗口接管，本页不再自动重连
    rooms: [],
    online: 0,
    maxRooms: 12,
    selectedId: null,
    currentRoom: null,
    currentRoomId: null,
    wantRoomId: null,
    joinIntent: false,
    joinIntentTimer: 0,
    mySeat: null,
    myColor: 0,
    you: null,
    serverOffset: 0,
    reconnectDelay: 1000,
    reconnectTimer: 0,
    heartbeatTimer: 0,
    roomSig: "",
    hallFeedSig: "",
    feed: [],
    prevPhase: null,
    prevSeats: {},
    countdownHideTimer: 0
  };

  const els = {};
  let tokenPromise = null;
  const $ = (id) => document.getElementById(id);

  function cacheDom() {
    [
      "lobbyView", "gameView", "roomGrid", "lobbyHint", "lobbyConn", "connLamp",
      "onlineCount", "hallClock", "hallFeed", "quickSitBtn", "quickWatchBtn",
      "newTableBtn", "lobbyMusicBtn", "lobbyMusicText", "gameMusicBtn",
      "gameMusicText", "nickBtn", "nickName", "nickSeal", "nickDialog",
      "nickForm", "nickInput", "nickSkip", "nickPreviewSeal",
      "tableBar", "tableBarGlyph", "tableBarName", "tableBarDesc",
      "tableSitBtn", "tableWatchBtn", "tableCloseBtn",
      "backToLobby", "gameRoomGlyph", "gameRoomName", "gameRoomMode",
      "onlinePanel", "onlineBlack", "onlineWhite", "onlineRoomStatus",
      "onlineWatchers", "onlineLeaveBtn", "onlineFeed", "watchBadge",
      "countdownOverlay", "countdownNumber", "countdownText",
      "modalRestart", "modalLobby", "toastStack", "musicToggle",
      "localPvpBtn", "localPveBtn", "exitHallBtn", "lobbyBackToIsland"
    ].forEach((id) => { els[id] = $(id); });
  }

  /* ---------------- 本地存储与小工具 ---------------- */

  function readPref(key) {
    try { return window.localStorage.getItem(key) || ""; } catch (e) { return ""; }
  }

  function writePref(key, value) {
    try { window.localStorage.setItem(key, value); } catch (e) { /* ignore */ }
  }

  function makeToken() {
    const bytes = new Uint8Array(16);
    if (window.crypto && typeof window.crypto.getRandomValues === "function") {
      window.crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    }
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }

  function readToken() {
    const value = readPref(TOKEN_KEY);
    return TOKEN_RE.test(value) ? value : "";
  }

  function ensureToken() {
    if (tokenPromise) return tokenPromise;
    tokenPromise = new Promise((resolve) => {
      const existing = readToken();
      if (existing) {
        state.token = existing;
        resolve(existing);
        return;
      }

      // 同一地址的标签页共用 localStorage。首次同时打开时双方都可能
      // 读到空 token；短暂协商后让较小的 token 胜出，避免同一浏览器
      // 被服务器当成两个玩家。
      state.tokenElection = true;
      state.token = makeToken();
      writePref(TOKEN_KEY, state.token);

      setTimeout(() => {
        state.tokenElection = false;
        const stored = readToken();
        if (stored) state.token = stored;
        if (readToken() !== state.token) writePref(TOKEN_KEY, state.token);
        resolve(state.token);
      }, 180);
    });
    return tokenPromise;
  }

  function adoptStoredToken() {
    if (state.playerId) return;
    const stored = readToken();
    if (stored && stored !== state.token) state.token = stored;
  }

  window.addEventListener("storage", (event) => {
    if (event.key !== TOKEN_KEY) return;
    if (event.newValue == null) {
      // 已上线的标签页发现 token 被清空时，把自己的身份写回去。
      if (state.playerId && state.token) writePref(TOKEN_KEY, state.token);
      return;
    }
    if (!state.tokenElection || !state.token) return;
    const stored = TOKEN_RE.test(event.newValue) ? event.newValue : "";
    if (!stored) return;
    if (stored < state.token) {
      state.token = stored;
      writePref(TOKEN_KEY, stored);
    } else if (stored > state.token) {
      writePref(TOKEN_KEY, state.token);
    }
  });

  function sanitizeName(raw) {
    return String(raw == null ? "" : raw)
      .replace(/[\u0000-\u001f\u007f<>]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 12);
  }

  function esc(text) {
    return String(text == null ? "" : text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function sealChar(name) {
    const n = String(name || "").trim();
    return n ? Array.from(n)[0] : "客";
  }

  function otherColor(c) {
    return c === 1 ? 2 : 1;
  }

  function colorName(c) {
    return c === 1 ? "黑方" : "白方";
  }

  /* ---------------- 昵称 ---------------- */

  function updateNickUI() {
    const name = state.name || DEFAULT_NAME;
    if (els.nickName) els.nickName.textContent = name;
    if (els.nickSeal) els.nickSeal.textContent = sealChar(name);
    if (els.nickPreviewSeal) els.nickPreviewSeal.textContent = sealChar(name);
    document.title = name + " · 松风棋馆";
  }

  function openNickDialog() {
    if (!els.nickDialog) return;
    if (els.nickInput) els.nickInput.value = state.name === DEFAULT_NAME ? "" : (state.name || "");
    if (els.nickPreviewSeal) els.nickPreviewSeal.textContent = sealChar(state.name);
    els.nickDialog.hidden = false;
    setTimeout(() => {
      try { els.nickInput.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
    }, 80);
  }

  function closeNickDialog() {
    if (els.nickDialog) els.nickDialog.hidden = true;
  }

  function commitNickname(raw, options) {
    const opts = options || {};
    const name = sanitizeName(raw) || DEFAULT_NAME;
    state.name = name;
    writePref(NAME_KEY, name);
    updateNickUI();
    closeNickDialog();

    if (!state.connected) {
      if (!state.welcomed) {
        if (state.ws && state.ws.readyState === WebSocket.OPEN) state.pendingName = name;
        startSession();
      }
      return;
    }
    if (opts.silent) return;
    send({ type: "setName", name });
  }

  /* ---------------- 连接棋馆 ---------------- */

  function wsUrl() {
    if (location.protocol === "http:" || location.protocol === "https:") {
      return (location.protocol === "https:" ? "wss:" : "ws:") + "//" + location.host + "/ws";
    }
    return "ws://localhost:3000/ws";
  }

  function startSession() {
    if (!state.name) state.name = readPref(NAME_KEY) || DEFAULT_NAME;
    updateNickUI();
    connect();
  }

  function connect() {
    if (state.superseded) return;
    if (!state.tokenReady) {
      ensureToken().then((token) => {
        state.token = token;
        state.tokenReady = true;
        connect();
      });
      return;
    }
    adoptStoredToken();
    if (state.ws && (state.ws.readyState === WebSocket.OPEN || state.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    clearTimeout(state.reconnectTimer);
    state.reconnectTimer = 0;
    setConn("connecting");

    let ws;
    try {
      ws = new WebSocket(wsUrl());
    } catch (e) {
      setConn("offline");
      scheduleReconnect();
      return;
    }
    state.ws = ws;

    ws.onopen = () => {
      if (state.ws !== ws) return;
      sendRaw({ type: "hello", name: state.name, token: state.token || "" });
      startHeartbeat();
    };

    ws.onmessage = (event) => {
      let msg;
      try {
        msg = JSON.parse(String(event.data));
      } catch (e) {
        return;
      }
      handleMessage(msg);
    };

    ws.onerror = () => { /* close 会接着触发 */ };

    ws.onclose = (event) => {
      if (state.ws !== ws) return;
      state.ws = null;
      state.connected = false;
      state.welcomed = false;
      stopHeartbeat();

      if (event && event.code === 4001) {
        // 同一个身份被新窗口/刷新后的连接接管，本页必须停止重连，
        // 否则两个标签页会互相顶号，来回踢。
        state.superseded = true;
        state.reconnectDelay = 1000;
        clearTimeout(state.reconnectTimer);
        state.reconnectTimer = 0;
        setConn("offline");
        if (els.lobbyConn) {
          els.lobbyConn.classList.add("bad");
          els.lobbyConn.textContent = "已在另一窗口继续 · 本页停止同步";
        }
        if (els.lobbyHint) {
          els.lobbyHint.textContent = "这个身份已在另一个窗口继续。刷新本页可以重新接管。";
          els.lobbyHint.classList.add("warn");
        }
        toast("此身份已在另一个窗口继续，本页已停止联机同步；刷新可重新接管。", "error");
        if (state.view === "online") {
          resetRoomState({ keepView: true });
          state.selectedId = null;
          showLobby();
        }
        return;
      }

      setConn("offline");
      if (state.view === "online") {
        toast("与棋馆断开，正在重连…", "error");
      }
      scheduleReconnect();
    };
  }

  function scheduleReconnect() {
    if (state.superseded || state.reconnectTimer) return;
    const delay = state.reconnectDelay;
    state.reconnectDelay = Math.min(Math.round(state.reconnectDelay * 1.7), 15000);
    state.reconnectTimer = setTimeout(() => {
      state.reconnectTimer = 0;
      connect();
    }, delay);
  }

  function startHeartbeat() {
    stopHeartbeat();
    state.heartbeatTimer = setInterval(() => {
      send({ type: "ping" }, true);
    }, 20000);
  }

  function stopHeartbeat() {
    clearInterval(state.heartbeatTimer);
    state.heartbeatTimer = 0;
  }

  function send(message, quiet) {
    return sendRaw(message, quiet);
  }

  function sendRaw(message, quiet) {
    const ws = state.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      if (!quiet) toast("还没连上棋馆，请稍候", "error");
      return false;
    }
    try {
      ws.send(JSON.stringify(message));
      return true;
    } catch (e) {
      if (!quiet) toast("发送失败，请检查网络", "error");
      return false;
    }
  }

  function setConn(kind) {
    const lamp = els.connLamp;
    if (lamp) {
      lamp.className = "hall-lamp " + (kind === "on" ? "on" : kind === "connecting" ? "connecting" : "off");
    }
    if (els.lobbyConn) {
      els.lobbyConn.classList.toggle("bad", kind === "offline");
      els.lobbyConn.textContent =
        kind === "on" ? "棋馆已掌灯 · 落子实时同步" :
        kind === "connecting" ? "正在掌灯…" :
        "与棋馆失去联系，正在重连…";
    }

    const usable = kind === "on";
    [els.quickSitBtn, els.quickWatchBtn, els.newTableBtn].forEach((btn) => {
      if (btn) btn.disabled = !usable;
    });
    document.querySelectorAll(".emote-bar button").forEach((btn) => {
      btn.disabled = !usable;
    });

    if (els.lobbyHint && kind === "offline" && state.view === "lobby") {
      els.lobbyHint.textContent = "暂时连不上棋馆。可以先用右侧「独自手谈」下本地棋，或检查服务是否启动。";
      els.lobbyHint.classList.add("warn");
    } else if (els.lobbyHint && usable && state.view === "lobby") {
      els.lobbyHint.classList.remove("warn");
      els.lobbyHint.textContent = "点一张桌子查看详情。空座可直接入座；对局中的桌子可以观战。";
    }

    if (state.view === "online") {
      if (els.gameRoomMode) {
        els.gameRoomMode.textContent = usable ? (state.mySeat ? "联机" : "观战") : "重连中…";
      }
    }

    if (window.WuziqiChat) window.WuziqiChat.onConnection(usable);
  }

  /* ---------------- 消息处理 ---------------- */

  function handleMessage(msg) {
    if (!msg || typeof msg.type !== "string") return;
    if (Number.isFinite(msg.serverTime)) {
      state.serverOffset = msg.serverTime - Date.now();
    }

    switch (msg.type) {
      case "welcome":
        handleWelcome(msg);
        break;
      case "lobby":
        handleLobby(msg);
        break;
      case "joined":
        handleJoined(msg);
        break;
      case "room":
        handleRoom(msg);
        break;
      case "left":
        handleLeft();
        break;
      case "created":
        toast("新桌已开");
        break;
      case "renamed":
        state.name = sanitizeName(msg.name) || DEFAULT_NAME;
        writePref(NAME_KEY, state.name);
        updateNickUI();
        break;
      case "toast":
        toast(msg.text || "", msg.kind || "");
        if (state.view === "online") pushFeed(msg.text || "");
        break;
      case "emote":
        handleEmote(msg);
        break;
      case "chat":
        if (window.WuziqiChat) window.WuziqiChat.onMessage(msg);
        break;
      case "chatHistory":
        if (window.WuziqiChat) window.WuziqiChat.onHistory(msg);
        break;
      case "chatError":
        if (window.WuziqiChat) window.WuziqiChat.onError(msg);
        break;
      case "error":
        toast(msg.message || "操作没有成功", "error");
        if (state.view === "lobby") {
          state.joinIntent = false;
          clearTimeout(state.joinIntentTimer);
          state.joinIntentTimer = 0;
        }
        if (window.WuziqiGame) window.WuziqiGame.clearOnlinePending();
        break;
      case "pong":
        break;
      default:
        break;
    }
  }

  function handleWelcome(msg) {
    state.playerId = msg.playerId || "";
    const welcomeToken = TOKEN_RE.test(msg.token || "") ? msg.token : "";
    if (welcomeToken) state.token = welcomeToken;
    state.name = sanitizeName(msg.name) || state.name || DEFAULT_NAME;
    if (state.pendingName && state.pendingName !== state.name) {
      state.name = state.pendingName;
      send({ type: "setName", name: state.name }, true);
    }
    state.pendingName = "";
    state.connected = true;
    state.welcomed = true;
    state.reconnectDelay = 1000;
    writePref(NAME_KEY, state.name);
    if (state.token) writePref(TOKEN_KEY, state.token);
    updateNickUI();
    setConn("on");
    if (Number.isFinite(msg.online)) {
      state.online = msg.online;
      updateOnlineCount();
    }
    send({ type: "lobby" }, true);

    // 断线重连后回到原来的棋桌；若服务器已恢复座位，会主动发 joined
    if (state.wantRoomId) {
      const wanted = state.wantRoomId;
      setTimeout(() => {
        if (state.view === "online" && state.wantRoomId === wanted &&
            (!state.currentRoom || state.currentRoom.id !== wanted)) {
          send({ type: "enterRoom", roomId: wanted }, true);
        }
      }, 350);
    }
  }

  function handleLobby(msg) {
    state.rooms = Array.isArray(msg.rooms) ? msg.rooms : [];
    state.online = Number(msg.online) || 0;
    state.maxRooms = Number(msg.maxRooms) || 12;
    if (Number.isFinite(msg.serverTime)) {
      state.serverOffset = msg.serverTime - Date.now();
    }
    updateOnlineCount();

    if (state.selectedId && !state.rooms.some((r) => r.id === state.selectedId)) {
      clearSelectedRoom();
    }
    if (state.view === "lobby") {
      renderRooms();
      renderHallFeed();
      updateTableBar();
    }
  }

  function handleJoined(msg) {
    if (!msg.room) return;
    const restoredSeat = !!(msg.you && msg.you.seat && msg.you.roomId === msg.room.id);
    if (!state.wantRoomId && !state.joinIntent && !restoredSeat) {
      // 用户已经退出棋局，但服务器还保留了座位
      send({ type: "leaveRoom" }, true);
      return;
    }
    clearTimeout(state.joinIntentTimer);
    state.joinIntentTimer = 0;
    state.joinIntent = false;
    state.currentRoom = msg.room;
    state.currentRoomId = msg.room.id;
    state.wantRoomId = msg.room.id;
    state.you = msg.you || null;
    deriveSeat();
    if (window.WuziqiChat) window.WuziqiChat.onRoom(msg.room);
    enterOnlineView();
    syncBoard();
    renderOnlinePanel();
    resetFeed();
    pushFeed("你已进入「" + msg.room.name + "」桌。");
    if (state.mySeat) {
      if (msg.room.status === "playing" || msg.room.status === "countdown") {
        pushFeed("对局进行中，你执" + (state.myColor === 1 ? "黑" : "白") + "。");
      } else {
        pushFeed("入座" + colorName(state.myColor) + "，等待棋友。");
      }
    } else {
      pushFeed("你开始观战，请安静欣赏这一局。");
    }
    state.prevPhase = msg.room.status;
    state.prevSeats = seatSnapshot(msg.room);
  }

  function handleRoom(msg) {
    const room = msg.room;
    if (!room) return;
    if (!state.wantRoomId) return;
    if (state.view !== "online") return;
    if (state.currentRoom && state.currentRoom.id !== room.id) return;
    if (room.id !== state.wantRoomId) return;

    const prev = state.currentRoom;
    state.currentRoom = room;
    state.currentRoomId = room.id;
    deriveSeat();
    if (window.WuziqiChat) window.WuziqiChat.onRoom(room);

    if (msg.notice) {
      toast(msg.notice);
      pushFeed(msg.notice);
    }
    if (Number.isFinite(room.serverTime)) {
      state.serverOffset = room.serverTime - Date.now();
    }

    syncBoard();
    renderOnlinePanel();
    trackRoomEvents(prev, room);
  }

  function handleLeft() {
    const wasOnline = state.view === "online";
    resetRoomState({ keepView: true });
    state.selectedId = null;
    showLobby();
    if (wasOnline) toast("已回到大厅");
  }

  function handleEmote(msg) {
    if (state.view !== "online") return;
    const who = msg.name || "棋客";
    pushFeed(who + "：" + msg.emoji);
    floatEmote(msg.emoji, who);
  }

  /* ---------------- 大厅渲染 ---------------- */

  function statusLabel(status) {
    return status === "playing" ? "对局中" :
           status === "countdown" ? "即将开局" :
           status === "ended" ? "复盘" : "等客";
  }

  function footLabel(room) {
    if (room.status === "playing") return "对局正酣";
    if (room.status === "countdown") return "即将开局";
    if (room.status === "ended") return "本局已终";
    const seated = (room.black ? 1 : 0) + (room.white ? 1 : 0);
    return seated === 1 ? "候一位棋友" : "虚位以待";
  }

  function seatRow(color, player) {
    if (!player) {
      return '<span class="seat-row empty ' + color + '">' +
        '<span class="seat-stone empty" aria-hidden="true"></span>' +
        '<span class="seat-name">虚位以待</span>' +
        '<span class="seat-state">空座</span>' +
        '</span>';
    }
    const isSelf = player.id === state.playerId;
    return '<span class="seat-row ' + color + '">' +
      '<span class="seat-stone ' + color + '" aria-hidden="true"></span>' +
      '<span class="seat-name">' + esc(player.name) + '</span>' +
      '<span class="seat-state' + (player.online ? "" : " offline") + '">' +
      (isSelf ? "你" : player.online ? "在线" : "离线") +
      '</span>' +
      '</span>';
  }

  function roomCard(room, index) {
    const selected = room.id === state.selectedId ? " selected" : "";
    const seated = !!room.black || !!room.white;
    return '<button type="button" class="room-card' + selected + '"' +
      ' data-room-id="' + esc(room.id) + '"' +
      ' data-status="' + esc(room.status) + '"' +
      ' style="animation-delay:' + Math.min(index * 45, 300) + 'ms"' +
      ' aria-label="' + esc(room.name + "桌，" + statusLabel(room.status)) + '">' +
      '<span class="room-card-head">' +
        '<span class="room-glyph" aria-hidden="true">' + esc(room.glyph || "棋") + '</span>' +
        '<span class="room-info">' +
          '<strong>' + esc(room.name) + '</strong>' +
          '<small>' + esc(room.desc || "灯下摆棋，静候来客") + '</small>' +
        '</span>' +
        '<span class="room-tag" data-status="' + esc(room.status) + '">' + statusLabel(room.status) + '</span>' +
      '</span>' +
      '<span class="room-seats">' +
        seatRow("black", room.black) +
        seatRow("white", room.white) +
      '</span>' +
      '<span class="room-card-foot">' +
        '<span class="foot-left"><span class="eye" aria-hidden="true"></span>观战 ' +
          (Number(room.spectators) || 0) + ' / ' + (room.spectatorsMax || 20) + '</span>' +
        '<span class="foot-turn">' + (seated || room.status === "ended" ? footLabel(room) : "静候来客") + '</span>' +
      '</span>' +
      '</button>';
  }

  function renderRooms() {
    if (!els.roomGrid) return;
    const rooms = state.rooms;
    const sig = JSON.stringify(rooms.map((r) => [
      r.id, r.status, r.black && [r.black.id, r.black.name, r.black.online],
      r.white && [r.white.id, r.white.name, r.white.online],
      r.spectators, r.countdownEndsAt, r.gameNo
    ]));
    if (sig !== state.roomSig) {
      state.roomSig = sig;
      if (!rooms.length) {
        els.roomGrid.innerHTML = '<p class="feed-line" style="grid-column:1/-1;text-align:center;padding:30px 0">' +
          '<span>灯</span><span>棋馆正在摆桌，请稍候…</span></p>';
      } else {
        els.roomGrid.innerHTML = rooms.map(roomCard).join("");
      }
    }
    updateSelectionClasses();
  }

  function updateSelectionClasses() {
    if (!els.roomGrid) return;
    els.roomGrid.querySelectorAll(".room-card").forEach((card) => {
      card.classList.toggle("selected", card.dataset.roomId === state.selectedId);
    });
  }

  function selectRoom(roomId) {
    state.selectedId = roomId;
    updateSelectionClasses();
    updateTableBar();
    if (els.tableBar) els.tableBar.hidden = false;
    if (els.lobbyView) els.lobbyView.classList.add("has-bar");
  }

  function expectJoin() {
    state.joinIntent = true;
    clearTimeout(state.joinIntentTimer);
    state.joinIntentTimer = setTimeout(() => {
      state.joinIntent = false;
      state.joinIntentTimer = 0;
    }, 10000);
  }

  function clearSelectedRoom() {
    state.selectedId = null;
    if (els.tableBar) els.tableBar.hidden = true;
    if (els.lobbyView) els.lobbyView.classList.remove("has-bar");
  }

  function selectedRoom() {
    return state.rooms.find((r) => r.id === state.selectedId) || null;
  }

  function updateTableBar() {
    const room = selectedRoom();
    if (!room || state.view !== "lobby") {
      if (els.tableBar && state.view === "lobby" && !room) els.tableBar.hidden = true;
      if (els.lobbyView && !room) els.lobbyView.classList.remove("has-bar");
      return;
    }
    if (els.tableBarGlyph) els.tableBarGlyph.textContent = room.glyph || "棋";
    if (els.tableBarName) els.tableBarName.textContent = room.name + "桌";
    if (els.tableBarDesc) els.tableBarDesc.textContent = room.desc || "";

    const emptyBlack = !room.black;
    const emptyWhite = !room.white;
    const canSit = room.status === "waiting" && (emptyBlack || emptyWhite) && state.connected;
    let sitText = "入座";
    if (canSit) {
      if (emptyBlack && emptyWhite) sitText = "入座";
      else sitText = "入座 · 执" + (emptyBlack ? "黑" : "白");
    } else if (room.status !== "waiting") {
      sitText = "暂满";
    } else if (!emptyBlack && !emptyWhite) {
      sitText = "已满";
    }
    if (els.tableSitBtn) {
      els.tableSitBtn.textContent = sitText;
      els.tableSitBtn.disabled = !canSit;
    }

    const watchFull = (Number(room.spectators) || 0) >= (room.spectatorsMax || 20);
    if (els.tableWatchBtn) {
      els.tableWatchBtn.textContent = watchFull ? "观战已满" : "观战";
      els.tableWatchBtn.disabled = watchFull || !state.connected;
    }
    if (els.tableBar) els.tableBar.hidden = false;
    if (els.lobbyView) els.lobbyView.classList.add("has-bar");
  }

  function updateOnlineCount() {
    if (els.onlineCount) els.onlineCount.textContent = String(state.online);
  }

  function roomSituation(room) {
    if (room.status === "playing") {
      return "对局正酣" + (room.spectators ? " · " + room.spectators + " 人观战" : "");
    }
    if (room.status === "countdown") return "双方已入座，即将开局";
    if (room.status === "ended") {
      if (room.winner === 1) return "黑方胜出 · 正在复盘";
      if (room.winner === 2) return "白方胜出 · 正在复盘";
      return "本局平局 · 正在复盘";
    }
    const seated = (room.black ? 1 : 0) + (room.white ? 1 : 0);
    if (seated === 1) return "已有一人候局";
    if (room.spectators) return room.spectators + " 人正在围观";
    return "虚位以待";
  }

  function renderHallFeed() {
    if (!els.hallFeed) return;
    const rooms = state.rooms.slice().sort((a, b) => {
      const rank = (r) => r.status === "playing" ? 0 : r.status === "countdown" ? 1 : r.status === "waiting" ? 2 : 3;
      return rank(a) - rank(b) || (b.spectators || 0) - (a.spectators || 0);
    }).slice(0, 4);

    const lines = [];
    const lively = rooms.some((r) =>
      r.status === "playing" || r.status === "countdown" || r.black || r.white
    );
    lines.push('<p class="feed-line"><span>灯</span><span><strong>' + state.online +
      ' 位棋客</strong>在馆中，' + (lively ? "棋声未歇。" : "静候来客。") + '</span></p>');
    for (const room of rooms) {
      lines.push('<p class="feed-line"><span>' + esc(room.glyph || "棋") + '</span><span><strong>' +
        esc(room.name) + '桌</strong> ' + esc(roomSituation(room)) + '</span></p>');
    }
    const sig = lines.join("|");
    if (sig === state.hallFeedSig) return;
    state.hallFeedSig = sig;
    els.hallFeed.innerHTML = lines.join("");
  }

  /* ---------------- 联机棋局 UI ---------------- */

  function seatSnapshot(room) {
    return {
      black: room.black ? { id: room.black.id, name: room.black.name } : null,
      white: room.white ? { id: room.white.id, name: room.white.name } : null
    };
  }

  function deriveSeat() {
    const room = state.currentRoom;
    if (!room) {
      state.mySeat = null;
      state.myColor = 0;
      return;
    }
    if (room.black && room.black.id === state.playerId) {
      state.mySeat = "black";
      state.myColor = 1;
    } else if (room.white && room.white.id === state.playerId) {
      state.mySeat = "white";
      state.myColor = 2;
    } else {
      state.mySeat = null;
      state.myColor = 0;
    }
  }

  function enterOnlineView() {
    const room = state.currentRoom;
    if (!room) return;
    state.view = "online";
    if (els.lobbyView) els.lobbyView.hidden = true;
    if (els.gameView) els.gameView.hidden = false;
    if (els.gameView) els.gameView.classList.add("online-mode");
    if (els.onlinePanel) els.onlinePanel.hidden = false;
    if (els.modalLobby) els.modalLobby.hidden = false;
    if (els.tableBar) els.tableBar.hidden = true;
    if (els.lobbyView) els.lobbyView.classList.remove("has-bar");
    if (els.gameRoomGlyph) els.gameRoomGlyph.textContent = room.glyph || "棋";
    if (els.gameRoomName) els.gameRoomName.textContent = room.name + "桌";
    if (els.gameRoomMode) els.gameRoomMode.textContent = state.mySeat ? "联机" : "观战";
    resizeBoardSoon();
    updateMusicButtons();
    window.scrollTo(0, 0);
  }

  function syncBoard() {
    if (!window.WuziqiGame || !state.currentRoom) return;
    window.WuziqiGame.syncOnline(state.currentRoom, { myColor: state.myColor });
  }

  function playerTag(el, player, seat) {
    if (!el) return;
    const dot = el.querySelector(".stone-dot");
    const nameEl = el.querySelector(".online-player-name");
    const tagEl = el.querySelector(".online-player-tag");
    if (dot) dot.className = "stone-dot " + (player ? seat : "empty");
    if (nameEl) nameEl.textContent = player ? player.name : "虚位以待";
    el.classList.toggle("me", !!(player && player.id === state.playerId));
    el.classList.toggle("offline", !!(player && !player.online));
    el.classList.toggle("active", !!(
      state.currentRoom && state.currentRoom.status === "playing" &&
      state.currentRoom.turn === (seat === "black" ? 1 : 2)
    ));
    if (tagEl) {
      tagEl.className = "online-player-tag";
      if (!player) {
        tagEl.textContent = "空座";
      } else if (player.id === state.playerId) {
        tagEl.textContent = "你";
        tagEl.classList.add("you");
      } else if (!player.online) {
        tagEl.textContent = "离线";
        tagEl.classList.add("off");
      } else if (state.currentRoom && state.currentRoom.status === "playing" &&
                 state.currentRoom.turn === (seat === "black" ? 1 : 2)) {
        tagEl.textContent = "思考中";
        tagEl.classList.add("thinking");
      } else {
        tagEl.textContent = "在线";
      }
    }
  }

  function onlineStatusText(room) {
    if (room.status === "waiting") {
      if (state.mySeat) return "已入座，等待另一位棋友…";
      return (room.black || room.white) ? "观战中 · 等待另一位棋友" : "观战中 · 等待棋友入座";
    }
    if (room.status === "countdown") {
      return state.mySeat ? "双方已入座，即将开局" : "观战中 · 双方即将开局";
    }
    if (room.status === "playing") {
      if (!state.mySeat) return "观战中 · 轮到" + colorName(room.turn);
      return room.turn === state.myColor ? "轮到你落子" : "等待对方落子";
    }
    if (room.status === "ended") {
      const win = room.winner === 1 ? 1 : room.winner === 2 ? 2 : 0;
      if (!win) return "本局平局";
      if (!state.mySeat) return colorName(win) + "获胜 · 本局结束";
      return win === state.myColor ? "你赢了 · 本局结束" : "对手获胜 · 本局结束";
    }
    return "";
  }

  function renderOnlinePanel() {
    const room = state.currentRoom;
    if (!room || state.view !== "online") return;
    playerTag(els.onlineBlack, room.black, "black");
    playerTag(els.onlineWhite, room.white, "white");

    if (els.onlineRoomStatus) els.onlineRoomStatus.textContent = onlineStatusText(room);
    if (els.onlineWatchers) {
      els.onlineWatchers.textContent = "观战 " + (room.spectators || 0) + " / " + (room.spectatorsMax || 20);
    }
    if (els.watchBadge) els.watchBadge.hidden = !!state.mySeat;
    if (els.gameRoomMode) els.gameRoomMode.textContent = state.mySeat ? "联机" : "观战";
    if (els.onlineLeaveBtn) {
      els.onlineLeaveBtn.textContent = (state.mySeat && room.status === "playing") ? "认输离局" : "退出棋局";
    }

    // 结算弹层里的“再来一局”
    const ended = room.status === "ended";
    if (els.modalLobby) els.modalLobby.hidden = !ended;
    if (els.modalRestart) {
      if (ended) {
        if (!state.mySeat) {
          els.modalRestart.textContent = "等待双方约战";
          els.modalRestart.disabled = true;
        } else if (!room.black || !room.white) {
          els.modalRestart.textContent = "等待新棋友";
          els.modalRestart.disabled = true;
        } else if (room.rematch && room.rematch[state.mySeat]) {
          els.modalRestart.textContent = "已约战 · 等待对手";
          els.modalRestart.disabled = true;
        } else {
          els.modalRestart.textContent = "再来一局";
          els.modalRestart.disabled = false;
        }
      } else {
        els.modalRestart.textContent = "再来一局";
        els.modalRestart.disabled = false;
      }
    }

    renderCountdown();
    renderOnlineFeed();
  }

  function trackRoomEvents(prev, room) {
    if (!prev) {
      state.prevPhase = room.status;
      state.prevSeats = seatSnapshot(room);
      return;
    }

    if (prev.status !== room.status) {
      if (room.status === "countdown") {
        pushFeed("双方已入座，三秒后开局。");
      } else if (room.status === "playing") {
        pushFeed("对局开始，" + colorName(room.turn) + "先行。");
      } else if (room.status === "ended") {
        pushFeed(room.winner ? colorName(room.winner) + "获胜，本局结束。" : "棋盘已满，本局平局。");
      } else if (room.status === "waiting" && (prev.status === "playing" || prev.status === "ended")) {
        pushFeed("棋桌重归安静，等待下一位棋友。");
      }
    }

    const before = state.prevSeats || {};
    for (const seat of ["black", "white"]) {
      const nowP = room[seat];
      const oldP = before[seat];
      if (nowP && (!oldP || oldP.id !== nowP.id)) {
        pushFeed(nowP.name + " 入座" + colorName(seat === "black" ? 1 : 2) + "。");
      } else if (!nowP && oldP) {
        pushFeed(oldP.name + " 离开了棋桌。");
      }
    }
    state.prevPhase = room.status;
    state.prevSeats = seatSnapshot(room);
  }

  function resetFeed() {
    state.feed = [];
    if (els.onlineFeed) els.onlineFeed.innerHTML = "";
  }

  function pushFeed(text) {
    if (!text) return;
    state.feed.push(text);
    if (state.feed.length > MAX_FEED) state.feed = state.feed.slice(-MAX_FEED);
    renderOnlineFeed();
  }

  function renderOnlineFeed() {
    if (!els.onlineFeed) return;
    els.onlineFeed.innerHTML = state.feed.map((line) =>
      '<p class="feed-line"><span>·</span><span>' + esc(line) + '</span></p>'
    ).join("");
  }

  /* ---------------- 倒计时 ---------------- */

  function renderCountdown() {
    const overlay = els.countdownOverlay;
    const room = state.currentRoom;
    if (!overlay) return;
    const active = state.view === "online" && room && room.status === "countdown" && room.countdownEndsAt;
    if (!active) {
      if (!state.countdownHideTimer) {
        overlay.hidden = true;
      }
      return;
    }
    clearTimeout(state.countdownHideTimer);
    state.countdownHideTimer = 0;
    overlay.hidden = false;
    const remaining = room.countdownEndsAt - (Date.now() + state.serverOffset);
    const seconds = Math.max(1, Math.min(3, Math.ceil(remaining / 1000)));
    if (els.countdownNumber) els.countdownNumber.textContent = String(seconds);
    if (els.countdownText) {
      els.countdownText.textContent = state.mySeat ? "对局即将开始" : "观战 · 对局即将开始";
    }
  }

  /* ---------------- 表情与提示 ---------------- */

  function floatEmote(emoji, name) {
    if (!emoji || state.view !== "online") return;
    const board = $("boardWrap");
    if (!board) return;
    const rect = board.getBoundingClientRect();
    if (!rect.width) return;
    const node = document.createElement("div");
    node.className = "emote-float";
    node.style.left = (rect.left + rect.width * (0.3 + Math.random() * 0.4)) + "px";
    node.style.top = (rect.top + rect.height * 0.26) + "px";
    node.innerHTML = '<span aria-hidden="true">' + esc(emoji) + '</span><small>' + esc(name || "") + '</small>';
    document.body.appendChild(node);
    setTimeout(() => node.remove(), 2300);
  }

  function toast(text, kind) {
    if (!text || !els.toastStack) return;
    while (els.toastStack.children.length >= 3) {
      els.toastStack.removeChild(els.toastStack.firstElementChild);
    }
    const node = document.createElement("div");
    node.className = "toast" + (kind ? " " + kind : "");
    node.textContent = text;
    els.toastStack.appendChild(node);
    setTimeout(() => {
      node.classList.add("out");
      setTimeout(() => node.remove(), 320);
    }, 3200);
  }

  /* ---------------- 视图切换 ---------------- */

  function resizeBoardSoon() {
    if (!window.WuziqiGame) return;
    // 先同步测量一次：后台标签页不会执行 requestAnimationFrame，
    // 若只依赖 rAF，棋盘会停留在 cssSize=0，导致点击坐标全部失效。
    window.WuziqiGame.resize();
    requestAnimationFrame(() => {
      window.WuziqiGame.resize();
      setTimeout(() => window.WuziqiGame.resize(), 80);
    });
    setTimeout(() => window.WuziqiGame.resize(), 240);
  }

  function showLobby() {
    state.view = "lobby";
    if (els.lobbyView) els.lobbyView.hidden = false;
    if (els.gameView) els.gameView.hidden = true;
    if (els.tableBar) els.tableBar.hidden = !state.selectedId;
    if (els.lobbyView) els.lobbyView.classList.toggle("has-bar", !!state.selectedId);
    // 3D 场景里暂停的本地棋局要留在案上，只有确实处于联机局时才清理棋盘。
    if (window.WuziqiGame && window.WuziqiGame.isOnline && window.WuziqiGame.isOnline()) {
      window.WuziqiGame.leaveOnline();
    }
    if (els.modalLobby) els.modalLobby.hidden = true;
    if (els.modalRestart) {
      els.modalRestart.textContent = "再来一局";
      els.modalRestart.disabled = false;
    }
    renderRooms();
    renderHallFeed();
    updateTableBar();
    updateMusicButtons();
    window.scrollTo(0, 0);
  }

  function leaveCurrentRoom(force) {
    const room = state.currentRoom;
    if (room && state.mySeat && room.status === "playing" && !force) {
      const ok = window.confirm("对局还没结束，现在离开会判负。确定退出吗？");
      if (!ok) return;
    }
    if (state.view === "online") {
      send({ type: "leaveRoom" }, true);
    }
    resetRoomState({ keepView: true });
    state.selectedId = null;
    showLobby();
  }

  function resetRoomState(options) {
    const opts = options || {};
    state.currentRoom = null;
    state.currentRoomId = null;
    state.wantRoomId = null;
    state.joinIntent = false;
    clearTimeout(state.joinIntentTimer);
    state.joinIntentTimer = 0;
    state.mySeat = null;
    state.myColor = 0;
    state.you = null;
    state.prevPhase = null;
    state.prevSeats = {};
    state.roomSig = "";
    if (window.WuziqiChat) window.WuziqiChat.reset();
    clearTimeout(state.countdownHideTimer);
    state.countdownHideTimer = 0;
    if (els.countdownOverlay) els.countdownOverlay.hidden = true;
    if (els.watchBadge) els.watchBadge.hidden = true;
    if (els.onlinePanel) els.onlinePanel.hidden = true;
    if (els.gameView) els.gameView.classList.remove("online-mode");
    if (els.modalLobby) els.modalLobby.hidden = true;
    if (els.modalRestart) {
      els.modalRestart.disabled = false;
      els.modalRestart.textContent = "再来一局";
    }
    if (window.WuziqiGame) window.WuziqiGame.leaveOnline();
    if (!opts.keepView) showLobby();
  }

  function openLocal(mode) {
    if (state.view === "online") leaveCurrentRoom(true);

    // 3D 场景模式下，本地棋局交给云岛场景壳完成进门与入座。
    if (window.WuziqiScene && window.WuziqiScene.isSceneMode &&
        window.WuziqiScene.isSceneMode()) {
      window.WuziqiScene.enterHallFromLobby(mode);
      return;
    }

    state.view = "local";
    if (els.lobbyView) els.lobbyView.hidden = true;
    if (els.gameView) {
      els.gameView.hidden = false;
      els.gameView.classList.remove("online-mode");
    }
    if (els.onlinePanel) els.onlinePanel.hidden = true;
    if (els.watchBadge) els.watchBadge.hidden = true;
    if (els.countdownOverlay) els.countdownOverlay.hidden = true;
    if (els.modalLobby) els.modalLobby.hidden = true;
    if (els.tableBar) els.tableBar.hidden = true;
    if (els.lobbyView) els.lobbyView.classList.remove("has-bar");
    if (els.modalRestart) {
      els.modalRestart.textContent = "再来一局";
      els.modalRestart.disabled = false;
    }
    if (els.gameRoomGlyph) els.gameRoomGlyph.textContent = "弈";
    if (els.gameRoomName) els.gameRoomName.textContent = "本地棋室";
    if (els.gameRoomMode) els.gameRoomMode.textContent = mode === "pve" ? "人机" : "双人";
    if (window.WuziqiGame) window.WuziqiGame.enterLocal(mode);
    resizeBoardSoon();
    updateMusicButtons();
    window.scrollTo(0, 0);
  }

  /* ---------------- 音乐 ---------------- */

  function updateMusicButtons() {
    if (!window.WuziqiAudio) return;
    let music = null;
    try { music = window.WuziqiAudio.getMusicState(); } catch (e) { /* ignore */ }
    const on = !!(music && music.enabled);
    [els.lobbyMusicBtn, els.gameMusicBtn].forEach((btn) => {
      if (!btn) return;
      btn.classList.toggle("is-on", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
    });
    if (els.lobbyMusicText) els.lobbyMusicText.textContent = on ? "音乐开" : "音乐关";
    if (els.gameMusicText) els.gameMusicText.textContent = on ? "音乐开" : "音乐";
  }

  function toggleMusic() {
    if (!window.WuziqiAudio) return;
    try {
      const music = window.WuziqiAudio.getMusicState();
      window.WuziqiAudio.unlockAudio();
      window.WuziqiAudio.setMusicEnabled(!music.enabled);
    } catch (e) { /* ignore */ }
    setTimeout(updateMusicButtons, 60);
    setTimeout(updateMusicButtons, 400);
  }

  /* ---------------- 时钟 ---------------- */

  function updateClock() {
    if (!els.hallClock) return;
    const d = new Date();
    const names = ["子", "丑", "寅", "卯", "辰", "巳", "午", "未", "申", "酉", "戌", "亥"];
    const idx = Math.floor(((d.getHours() + 1) % 24) / 2);
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    els.hallClock.textContent = names[idx] + "时 · " + hh + ":" + mm;
  }

  /* ---------------- 事件绑定 ---------------- */

  function bindEvents() {
    if (els.roomGrid) {
      els.roomGrid.addEventListener("click", (e) => {
        const card = e.target.closest(".room-card");
        if (!card) return;
        selectRoom(card.dataset.roomId);
      });
      els.roomGrid.addEventListener("dblclick", (e) => {
        const card = e.target.closest(".room-card");
        if (!card) return;
        const room = state.rooms.find((r) => r.id === card.dataset.roomId);
        if (room && state.connected) {
          expectJoin();
          send({ type: "enterRoom", roomId: room.id });
        }
      });
    }

    if (els.tableSitBtn) {
      els.tableSitBtn.addEventListener("click", () => {
        const room = selectedRoom();
        if (!room || !state.connected) return;
        const hasSeat = room.status === "waiting" && (!room.black || !room.white);
        if (!hasSeat) {
          toast("这张桌子暂时不能入座", "error");
          return;
        }
        expectJoin();
        send({ type: "enterRoom", roomId: room.id });
        send({ type: "sit" });
      });
    }

    if (els.tableWatchBtn) {
      els.tableWatchBtn.addEventListener("click", () => {
        const room = selectedRoom();
        if (!room || !state.connected) return;
        expectJoin();
        send({ type: "enterRoom", roomId: room.id });
      });
    }

    if (els.tableCloseBtn) {
      els.tableCloseBtn.addEventListener("click", () => {
        clearSelectedRoom();
        updateSelectionClasses();
      });
    }

    if (els.quickSitBtn) els.quickSitBtn.addEventListener("click", () => {
      expectJoin();
      send({ type: "quickSit" });
    });
    if (els.quickWatchBtn) els.quickWatchBtn.addEventListener("click", () => {
      expectJoin();
      send({ type: "quickWatch" });
    });
    if (els.newTableBtn) {
      els.newTableBtn.addEventListener("click", () => {
        if (state.rooms.length >= state.maxRooms) {
          toast("棋馆最多 " + state.maxRooms + " 张桌子", "error");
          return;
        }
        expectJoin();
        send({ type: "createRoom", sit: true });
      });
    }

    if (els.localPvpBtn) els.localPvpBtn.addEventListener("click", () => openLocal("pvp"));
    if (els.localPveBtn) els.localPveBtn.addEventListener("click", () => openLocal("pve"));
    if (els.backToLobby) {
      els.backToLobby.addEventListener("click", () => {
        if (state.view === "online") leaveCurrentRoom(false);
        else showLobby();
      });
    }
    if (els.exitHallBtn) {
      els.exitHallBtn.addEventListener("click", () => {
        if (window.WuziqiScene) window.WuziqiScene.requestExitHall();
      });
    }
    if (els.lobbyBackToIsland) {
      els.lobbyBackToIsland.addEventListener("click", () => {
        if (window.WuziqiScene) window.WuziqiScene.closeLobbyOverlay();
      });
    }
    if (els.onlineLeaveBtn) {
      els.onlineLeaveBtn.addEventListener("click", () => leaveCurrentRoom(false));
    }
    if (els.modalLobby) {
      els.modalLobby.addEventListener("click", () => leaveCurrentRoom(true));
    }

    document.querySelectorAll(".emote-bar button").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (!state.connected) return;
        const emoji = btn.dataset.emote;
        if (!emoji) return;
        if (send({ type: "emote", emoji })) {
          btn.disabled = true;
          setTimeout(() => { if (state.connected) btn.disabled = false; }, 1600);
        }
      });
    });

    if (els.nickBtn) els.nickBtn.addEventListener("click", openNickDialog);
    if (els.nickForm) {
      els.nickForm.addEventListener("submit", (e) => {
        e.preventDefault();
        commitNickname(els.nickInput ? els.nickInput.value : "");
      });
    }
    if (els.nickSkip) {
      els.nickSkip.addEventListener("click", () => commitNickname(DEFAULT_NAME));
    }
    if (els.nickInput) {
      els.nickInput.addEventListener("input", () => {
        if (els.nickPreviewSeal) {
          els.nickPreviewSeal.textContent = sealChar(sanitizeName(els.nickInput.value));
        }
      });
    }
    if (els.nickDialog) {
      els.nickDialog.addEventListener("click", (e) => {
        if (e.target === els.nickDialog && state.name) closeNickDialog();
      });
    }

    [els.lobbyMusicBtn, els.gameMusicBtn].forEach((btn) => {
      if (btn) btn.addEventListener("click", toggleMusic);
    });
    if (els.musicToggle) els.musicToggle.addEventListener("change", updateMusicButtons);

    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      if (els.nickDialog && !els.nickDialog.hidden) {
        if (!state.name) commitNickname(DEFAULT_NAME);
        else closeNickDialog();
        return;
      }
      if (state.view === "online") leaveCurrentRoom(false);
    });

    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && !state.connected && state.view) connect();
    });

    window.addEventListener("beforeunload", () => {
      if (state.ws && state.ws.readyState === WebSocket.OPEN) {
        try { state.ws.close(1000, "page unload"); } catch (e) { /* ignore */ }
      }
    });
  }

  /* ---------------- 3D 场景桥接 ---------------- */

  function openOverlay() {
    showLobby();
  }

  function closeOverlay() {
    if (els.lobbyView) els.lobbyView.hidden = true;
  }

  window.WuziqiLobby = {
    openOverlay,
    closeOverlay
  };

  /* ---------------- 初始化 ---------------- */

  function init() {
    cacheDom();
    state.name = readPref(NAME_KEY);
    ensureToken().then((token) => {
      state.token = token;
      state.tokenReady = true;
    });
    if (!state.name) state.name = "";
    updateNickUI();
    bindEvents();
    updateClock();
    setInterval(updateClock, 20000);
    setInterval(renderCountdown, 150);
    updateMusicButtons();
    setTimeout(updateMusicButtons, 600);

    if (window.WuziqiChat) {
      window.WuziqiChat.init({
        send: (message) => sendRaw(message),
        toast: (text, kind) => toast(text, kind),
        getSelfId: () => state.playerId
      });
    }

    if (window.WuziqiGame) {
      window.WuziqiGame.setOnlineHooks({
        onMove(x, y) {
          if (!send({ type: "move", x, y })) {
            window.WuziqiGame.clearOnlinePending();
          }
        },
        onRematch() {
          if (send({ type: "rematch" })) {
            pushFeed("已向对手发出再来一局的邀请。");
          }
        },
        onLeave() {
          leaveCurrentRoom(true);
        }
      });
    }

    if (state.name) {
      startSession();
    } else {
      if (els.lobbyConn) els.lobbyConn.textContent = "取个名号，便可入馆";
      if (els.connLamp) els.connLamp.className = "hall-lamp connecting";
      showLobby();
      openNickDialog();
    }
  }

  init();
})();

(function () {
  "use strict";

  /* ============================================================
   * 松风棋馆 · 棋桌聊天
   * 只接收服务端下发的本房间消息；正文一律按纯文本渲染。
   * ============================================================ */

  const BLOCK_KEY = "wuziqi.chat.blocked";
  const MAX_MESSAGES = 100;
  const MAX_INPUT = 200;

  const state = {
    initialized: false,
    roomId: null,
    selfId: "",
    inRoom: false,
    connected: false,
    messages: [],
    filter: "all",
    blocked: new Set(),
    unread: 0,
    tab: "feed",
    pending: new Map(),
    cooldownUntil: 0,
    cooldownTimer: 0,
    cooldownTick: 0,
    getSelfId: null,
    send: null,
    toast: null
  };

  const els = {};
  const $ = (id) => document.getElementById(id);

  /* ---------------- 本地存储 ---------------- */

  function readBlocked() {
    try {
      const raw = window.localStorage.getItem(BLOCK_KEY);
      if (!raw) return [];
      const list = JSON.parse(raw);
      return Array.isArray(list)
        ? list.filter((id) => typeof id === "string" && id)
        : [];
    } catch (e) {
      return [];
    }
  }

  function saveBlocked() {
    try {
      window.localStorage.setItem(BLOCK_KEY, JSON.stringify([...state.blocked]));
    } catch (e) { /* ignore */ }
  }

  /* ---------------- 小工具 ---------------- */

  function sealChar(name) {
    const n = String(name || "").trim();
    return n ? Array.from(n)[0] : "客";
  }

  function formatTime(at) {
    const value = Number(at);
    if (!Number.isFinite(value)) return "";
    const d = new Date(value);
    return String(d.getHours()).padStart(2, "0") + ":" +
      String(d.getMinutes()).padStart(2, "0");
  }

  function updateScope(room) {
    if (!els.chatScope) return;
    if (!room) {
      els.chatScope.textContent = "本桌公开 · 进入棋桌后可聊天";
      return;
    }
    const seats = (room.black ? 1 : 0) + (room.white ? 1 : 0);
    const total = seats + (Number(room.spectators) || 0);
    els.chatScope.textContent = "本桌公开 · " + total + " 人在房";
  }

  function setHint(text, warn) {
    if (!els.chatHint) return;
    els.chatHint.textContent = text || "";
    els.chatHint.classList.toggle("warn", !!warn);
  }

  function updateUnread() {
    if (!els.chatUnread) return;
    els.chatUnread.hidden = state.unread <= 0;
    els.chatUnread.textContent = state.unread > 99 ? "99+" : String(state.unread);
  }

  function updateBlockedUI() {
    if (!els.chatClearBlocks) return;
    els.chatClearBlocks.hidden = state.blocked.size === 0;
    els.chatClearBlocks.textContent = "清除屏蔽 " + state.blocked.size;
  }

  function updateFilterUI() {
    if (els.chatFilterAll) {
      els.chatFilterAll.classList.toggle("active", state.filter === "all");
      els.chatFilterAll.setAttribute("aria-pressed", state.filter === "all" ? "true" : "false");
    }
    if (els.chatFilterPlayers) {
      els.chatFilterPlayers.classList.toggle("active", state.filter === "players");
      els.chatFilterPlayers.setAttribute("aria-pressed", state.filter === "players" ? "true" : "false");
    }
  }

  function updateComposer() {
    const cooling = Date.now() < state.cooldownUntil;
    const usable = state.inRoom && state.connected && !!state.send;
    if (els.chatSendBtn) els.chatSendBtn.disabled = !usable || cooling;
    if (els.chatInput) {
      els.chatInput.disabled = !state.inRoom || !state.connected;
      if (!state.inRoom) {
        els.chatInput.placeholder = "进入棋桌后可聊天";
      } else if (!state.connected) {
        els.chatInput.placeholder = "与棋馆断开，聊天暂停";
      } else if (cooling) {
        els.chatInput.placeholder = "稍等片刻再发…";
      } else {
        els.chatInput.placeholder = "对本桌说点什么…";
      }
    }
  }

  function isNearBottom() {
    if (!els.chatLog) return true;
    return els.chatLog.scrollHeight - els.chatLog.scrollTop - els.chatLog.clientHeight < 48;
  }

  function scrollToBottom() {
    if (!els.chatLog) return;
    els.chatLog.scrollTop = els.chatLog.scrollHeight;
    if (els.chatJumpBtn) els.chatJumpBtn.hidden = true;
  }

  /* ---------------- 筛选与渲染 ---------------- */

  function isVisible(message) {
    if (!message || typeof message.text !== "string") return false;
    if (message.playerId && state.blocked.has(message.playerId)) return false;
    if (state.filter === "players" && message.role !== "player") return false;
    return true;
  }

  function buildMessage(message) {
    const row = document.createElement("article");
    row.className = "chat-msg" +
      (message.playerId === state.selfId ? " mine" : "") +
      (message.role === "spectator" ? " spectator" : "");
    row.dataset.seq = String(message.seq || "");

    const avatar = document.createElement("span");
    avatar.className = "chat-avatar";
    avatar.setAttribute("aria-hidden", "true");
    avatar.textContent = sealChar(message.name);

    const body = document.createElement("div");
    body.className = "chat-body";

    const meta = document.createElement("div");
    meta.className = "chat-meta";

    const name = document.createElement("span");
    name.className = "chat-name";
    name.textContent = message.name || "棋客";
    meta.appendChild(name);

    const tag = document.createElement("span");
    tag.className = "chat-tag " + (
      message.role === "spectator" ? "spectator" :
      message.seat === "black" ? "black" :
      message.seat === "white" ? "white" : "player"
    );
    tag.textContent = message.role === "spectator"
      ? "观战"
      : message.seat === "black" ? "黑" : message.seat === "white" ? "白" : "棋手";
    meta.appendChild(tag);

    const time = document.createElement("time");
    time.className = "chat-time";
    time.textContent = formatTime(message.at);
    meta.appendChild(time);

    if (message.playerId && message.playerId !== state.selfId) {
      const blockBtn = document.createElement("button");
      blockBtn.type = "button";
      blockBtn.className = "chat-block";
      blockBtn.textContent = "屏蔽";
      blockBtn.title = "只在本机隐藏此人的聊天";
      blockBtn.setAttribute("aria-label", "屏蔽 " + (message.name || "该棋客") + " 的聊天");
      blockBtn.addEventListener("click", () => {
        blockPlayer(message.playerId, message.name);
      });
      meta.appendChild(blockBtn);
    }

    const text = document.createElement("p");
    text.className = "chat-text";
    text.textContent = message.text;

    body.appendChild(meta);
    body.appendChild(text);
    row.appendChild(avatar);
    row.appendChild(body);
    return row;
  }

  function renderMessages() {
    if (!els.chatLog) return;
    const visible = state.messages.filter(isVisible);
    els.chatLog.innerHTML = "";
    const frag = document.createDocumentFragment();
    for (const message of visible) frag.appendChild(buildMessage(message));
    els.chatLog.appendChild(frag);

    if (els.chatEmpty) {
      els.chatEmpty.hidden = visible.length > 0;
      els.chatEmpty.textContent = state.messages.length
        ? "当前筛选下没有消息。"
        : "还没有人说话，先打个招呼吧。";
    }
  }

  function blockPlayer(playerId, name) {
    if (!playerId || playerId === state.selfId) return;
    state.blocked.add(playerId);
    saveBlocked();
    updateBlockedUI();
    renderMessages();
    setHint("已在本机屏蔽 " + (name || "该棋客") + " 的聊天");
  }

  function clearBlocked() {
    state.blocked.clear();
    saveBlocked();
    updateBlockedUI();
    renderMessages();
    setHint("已恢复显示所有棋客的聊天");
  }

  /* ---------------- 标签与滚动 ---------------- */

  function switchTab(tab) {
    state.tab = tab === "chat" ? "chat" : "feed";
    if (els.onlineFeedPanel) els.onlineFeedPanel.hidden = state.tab !== "feed";
    if (els.chatPanel) els.chatPanel.hidden = state.tab !== "chat";
    if (els.feedTabBtn) {
      els.feedTabBtn.classList.toggle("active", state.tab === "feed");
      els.feedTabBtn.setAttribute("aria-selected", state.tab === "feed" ? "true" : "false");
    }
    if (els.chatTabBtn) {
      els.chatTabBtn.classList.toggle("active", state.tab === "chat");
      els.chatTabBtn.setAttribute("aria-selected", state.tab === "chat" ? "true" : "false");
    }
    if (state.tab === "chat") {
      state.unread = 0;
      updateUnread();
      if (els.chatJumpBtn) els.chatJumpBtn.hidden = true;
      scrollToBottom();
    }
  }

  function onScroll() {
    if (state.tab !== "chat") return;
    if (isNearBottom()) {
      if (state.unread) {
        state.unread = 0;
        updateUnread();
      }
      if (els.chatJumpBtn) els.chatJumpBtn.hidden = true;
    } else if (state.unread > 0 && els.chatJumpBtn) {
      els.chatJumpBtn.hidden = false;
    }
  }

  /* ---------------- 发送 ---------------- */

  function paintCooldownLabel() {
    if (!els.chatSendBtn) return;
    const left = state.cooldownUntil - Date.now();
    if (left > 0) {
      els.chatSendBtn.textContent = Math.max(1, Math.ceil(left / 1000)) + "s 后可发";
    } else if (els.chatSendBtn.textContent !== "发送") {
      els.chatSendBtn.textContent = "发送";
    }
  }

  function stopCooldown() {
    state.cooldownUntil = 0;
    clearTimeout(state.cooldownTimer);
    state.cooldownTimer = 0;
    clearInterval(state.cooldownTick);
    state.cooldownTick = 0;
    if (els.chatSendBtn) els.chatSendBtn.textContent = "发送";
  }

  function beginCooldown(ms) {
    const wait = Math.max(0, Number(ms) || 0);
    if (!wait) return;
    state.cooldownUntil = Date.now() + wait;
    clearTimeout(state.cooldownTimer);
    clearInterval(state.cooldownTick);
    paintCooldownLabel();
    state.cooldownTick = setInterval(paintCooldownLabel, 200);
    updateComposer();
    const seconds = wait >= 1000
      ? (wait / 1000).toFixed(wait % 1000 === 0 ? 0 : 1)
      : (wait / 1000).toFixed(1);
    setHint("稍等 " + seconds + " 秒再发", true);
    state.cooldownTimer = setTimeout(() => {
      stopCooldown();
      updateComposer();
      setHint("");
    }, wait + 40);
  }

  function sendChat() {
    if (!els.chatInput) return;
    const text = els.chatInput.value.trim();
    if (!text) {
      setHint("先写点什么再发", true);
      return;
    }
    if (!state.inRoom || !state.connected || !state.send) {
      setHint("还没连上棋馆，聊天暂停", true);
      return;
    }
    if (Date.now() < state.cooldownUntil) return;
    if (Array.from(text).length > MAX_INPUT) {
      setHint("一条最多 " + MAX_INPUT + " 字", true);
      return;
    }

    const clientId = "c_" + Date.now().toString(36) + "_" +
      Math.random().toString(36).slice(2, 8);
    state.pending.set(clientId, text);
    while (state.pending.size > 20) {
      state.pending.delete(state.pending.keys().next().value);
    }

    const ok = state.send({ type: "chatSend", text, clientId });
    if (!ok) {
      state.pending.delete(clientId);
      setHint("发送失败，请检查网络", true);
      return;
    }

    els.chatInput.value = "";
    setHint("");
    try { els.chatInput.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
  }

  /* ---------------- 服务端消息 ---------------- */

  function onRoom(room) {
    const nextId = room && room.id ? String(room.id) : null;
    state.selfId = state.getSelfId ? String(state.getSelfId() || "") : state.selfId;
    const changed = nextId !== state.roomId;

    state.roomId = nextId;
    state.inRoom = !!nextId;

    if (changed) {
      state.messages = [];
      state.unread = 0;
      state.pending.clear();
      stopCooldown();
      switchTab("feed");
      renderMessages();
      updateUnread();
      updateComposer();
      setHint("");
      if (els.chatLog) els.chatLog.scrollTop = 0;
    }

    updateScope(room);
    updateComposer();
  }

  function onHistory(message) {
    if (!message || String(message.roomId || "") !== state.roomId) return;
    const list = Array.isArray(message.messages) ? message.messages : [];
    const seen = new Set();
    const clean = [];
    for (const item of list) {
      if (!item || !Number.isFinite(item.seq) || seen.has(item.seq)) continue;
      if (typeof item.text !== "string") continue;
      seen.add(item.seq);
      clean.push(item);
    }
    clean.sort((a, b) => a.seq - b.seq);
    state.messages = clean.slice(-MAX_MESSAGES);
    state.pending.clear();
    renderMessages();
    if (state.tab === "chat") {
      state.unread = 0;
      updateUnread();
      scrollToBottom();
    }
  }

  function onMessage(message) {
    if (!message || String(message.roomId || "") !== state.roomId) return;
    const item = message.message;
    if (!item || !Number.isFinite(item.seq) || typeof item.text !== "string") return;
    if (state.messages.some((m) => m.seq === item.seq)) return;

    if (item.clientId) state.pending.delete(item.clientId);

    const nearBottom = isNearBottom();
    const prevScrollTop = els.chatLog ? els.chatLog.scrollTop : 0;
    const visible = isVisible(item);

    state.messages.push(item);
    state.messages.sort((a, b) => a.seq - b.seq);
    if (state.messages.length > MAX_MESSAGES) {
      state.messages = state.messages.slice(-MAX_MESSAGES);
    }

    renderMessages();
    if (state.tab === "chat" && nearBottom) {
      scrollToBottom();
    } else if (els.chatLog) {
      els.chatLog.scrollTop = prevScrollTop;
    }

    if (visible && item.playerId !== state.selfId && (state.tab !== "chat" || !nearBottom)) {
      state.unread += 1;
      updateUnread();
      if (state.tab === "chat" && els.chatJumpBtn) {
        els.chatJumpBtn.hidden = false;
      }
    }
  }

  function onError(message) {
    if (!message) return;
    const retryAfter = Number(message.retryAfter);
    if (Number.isFinite(retryAfter) && retryAfter > 0) beginCooldown(retryAfter);

    if (message.clientId && state.pending.has(message.clientId)) {
      const text = state.pending.get(message.clientId);
      state.pending.delete(message.clientId);
      if (els.chatInput && !els.chatInput.value) els.chatInput.value = text;
    }

    const text = message.message || "消息发送失败";
    setHint(text, true);
    if (message.code !== "rate_limited" && message.code !== "room_busy" &&
        message.code !== "duplicate" && state.toast) {
      state.toast(text, "error");
    }
  }

  function onConnection(connected) {
    state.connected = !!connected;
    updateComposer();
    if (!state.connected && state.inRoom) {
      setHint("与棋馆断开，聊天暂停", true);
    } else if (state.connected && state.inRoom) {
      setHint("");
    }
  }

  function reset() {
    state.roomId = null;
    state.inRoom = false;
    state.messages = [];
    state.unread = 0;
    state.pending.clear();
    stopCooldown();
    switchTab("feed");
    renderMessages();
    updateScope(null);
    updateUnread();
    updateComposer();
    setHint("");
  }

  /* ---------------- 初始化 ---------------- */

  function cacheDom() {
    [
      "feedTabBtn", "chatTabBtn", "chatUnread",
      "onlineFeedPanel", "chatPanel",
      "chatScope", "chatClearBlocks",
      "chatFilterAll", "chatFilterPlayers",
      "chatLog", "chatJumpBtn", "chatEmpty",
      "chatInput", "chatSendBtn", "chatHint"
    ].forEach((id) => { els[id] = $(id); });
  }

  function bindEvents() {
    if (els.feedTabBtn) {
      els.feedTabBtn.addEventListener("click", () => switchTab("feed"));
    }
    if (els.chatTabBtn) {
      els.chatTabBtn.addEventListener("click", () => switchTab("chat"));
    }
    if (els.chatFilterAll) {
      els.chatFilterAll.addEventListener("click", () => {
        state.filter = "all";
        updateFilterUI();
        renderMessages();
      });
    }
    if (els.chatFilterPlayers) {
      els.chatFilterPlayers.addEventListener("click", () => {
        state.filter = "players";
        updateFilterUI();
        renderMessages();
      });
    }
    if (els.chatClearBlocks) {
      els.chatClearBlocks.addEventListener("click", clearBlocked);
    }
    if (els.chatLog) {
      els.chatLog.addEventListener("scroll", onScroll, { passive: true });
    }
    if (els.chatJumpBtn) {
      els.chatJumpBtn.addEventListener("click", () => {
        state.unread = 0;
        updateUnread();
        scrollToBottom();
      });
    }
    if (els.chatInput) {
      els.chatInput.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" || event.shiftKey) return;
        // 中文输入法选词时按 Enter 不能发送。
        if (event.isComposing || event.keyCode === 229) return;
        event.preventDefault();
        sendChat();
      });
    }
    if (els.chatSendBtn) {
      els.chatSendBtn.addEventListener("click", sendChat);
    }
  }

  function init(options) {
    if (state.initialized) return;
    state.initialized = true;
    const opts = options || {};
    state.send = typeof opts.send === "function" ? opts.send : null;
    state.toast = typeof opts.toast === "function" ? opts.toast : null;
    state.getSelfId = typeof opts.getSelfId === "function" ? opts.getSelfId : null;
    cacheDom();
    state.blocked = new Set(readBlocked());
    bindEvents();
    updateFilterUI();
    updateBlockedUI();
    updateScope(null);
    updateUnread();
    updateComposer();
    switchTab("feed");
    renderMessages();
  }

  window.WuziqiChat = {
    init,
    onRoom,
    onHistory,
    onMessage,
    onError,
    onConnection,
    reset,
    isActive: () => state.inRoom
  };
})();

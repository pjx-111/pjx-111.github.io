import * as THREE from "three";
import { roster, selectedCharacter, rememberCharacter } from "./world/roster.js?v=2";
import { createExterior } from "./world/exterior.js?v=10";
import { createInterior } from "./world/interior.js?v=7";
import { createJump, requestJump, movePlayer } from "./movement.js?v=2";

/* ============================================================
 * 松风棋馆 · 3D 场景外壳
 * 探索云岛 → 入馆 → 在棋室中继续使用原有 2D 棋盘
 * ============================================================ */

const $ = (id) => document.getElementById(id);
const HAS_TOUCH = (window.matchMedia && window.matchMedia("(pointer: coarse)").matches) ||
  (navigator.maxTouchPoints || 0) > 0;
const REDUCE_MOTION = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
const MAX_PIXEL_RATIO = HAS_TOUCH ? 1.45 : 1.8;
const MOUSE_LOOK_SPEED = 0.0032;

const app = {
  active: false,
  ready: false,
  classic: false,
  mode: "explore",            // explore | entering | playing | exiting
  busy: false,
  lobbyOpen: false,
  nearDoor: false,
  loadedOnce: false,
  syncQueued: false,
  player: {
    pos: new THREE.Vector3(0, 0.015, 27.2),
    yaw: Math.PI,
    targetYaw: Math.PI,
    speed: 0,
    turn: 0,
    jump: createJump()
  },
  cam: {
    yaw: 0.02,
    pitch: 0.22,
    dist: 6.4,
    targetDist: 6.4,
    look: new THREE.Vector3(0, 1.3, 24)
  },
  keys: new Set(),
  joystick: { x: 0, y: 0, active: false, pointerId: null },
  drag: { points: new Map(), pinch: 0, pinchDist: 0 }
};

const els = {};
let renderer = null;
let scene = null;
let camera = null;
let exterior = null;
let interior = null;
let character = null;
let characterId;
const characters = new Map();
let lastTick = 0;
let elapsedTime = 0;
let loadTimer = 0;
let shellObserver = null;
let mouseLockRequested = false;
let mouseLockFailed = false;

const FOCUS = new THREE.Vector3();
const DESIRED = new THREE.Vector3();

/* ---------------- 小工具 ---------------- */

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function cacheDom() {
  [
    "sceneRoot", "sceneCanvas", "exploreHud", "sceneHelpPanel",
    "sceneHelpBtn", "sceneLobbyBtn", "interactPrompt", "interactText",
    "mobileInteractBtn", "sceneJoystick", "exploreHint", "sceneFade",
    "sceneLoading", "sceneLoadingBar", "sceneSkipBtn", "exitHallDialog",
    "exitHallSub", "exitStayBtn", "exitConfirmBtn", "lobbyView", "gameView",
    "nickDialog", "exitHallBtn", "modalExitHall", "lobbyBackToIsland",
    "gameRoomGlyph", "gameRoomName", "gameRoomMode", "onlinePanel",
    "sceneClassicBtn", "mobileJumpBtn", "sceneCharacterBtn", "sceneCharacterDialog", "sceneCharacterPreview"
  ].forEach((id) => { els[id] = $(id); });
}

function supportsWebGL() {
  try {
    const canvas = document.createElement("canvas");
    return !!(window.WebGLRenderingContext &&
      (canvas.getContext("webgl2") || canvas.getContext("webgl")));
  } catch (e) {
    return false;
  }
}

function isTypingTarget(target) {
  if (!target) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

function angleDelta(from, to) {
  let d = (to - from + Math.PI) % (Math.PI * 2);
  if (d < 0) d += Math.PI * 2;
  return d - Math.PI;
}

function sceneInputBlocked() {
  if (!app.active || !app.ready || app.busy) return true;
  if (app.mode !== "explore") return true;
  if (app.lobbyOpen) return true;
  if (els.lobbyView && !els.lobbyView.hidden) return true;
  if (els.gameView && !els.gameView.hidden) return true;
  if (els.nickDialog && !els.nickDialog.hidden) return true;
  if (els.exitHallDialog && !els.exitHallDialog.hidden) return true;
  if (els.sceneCharacterDialog?.open) return true;
  return false;
}

/* ---------------- 启动与回退 ---------------- */

function boot() {
  cacheDom();
  if (els.sceneSkipBtn) {
    els.sceneSkipBtn.addEventListener("click", () => enterClassicMode());
  }

  // 可通过 ?classic=1 直接进入经典大厅，方便低性能设备或快速开局。
  const query = new URLSearchParams(window.location.search);
  if (query.get("classic") === "1") {
    enterClassicMode();
    return;
  }

  if (!supportsWebGL()) {
    failScene("当前浏览器没有可用的 WebGL，正在返回经典大厅…");
    return;
  }

  startLoading();
  document.body.classList.add("scene-mode", "scene-explore");
  if (els.lobbyView) els.lobbyView.hidden = true;

  try {
    setupRenderer();
    setupWorld();
    setupInput();
    setupShellObserver();
    bindUi();
    app.active = true;
    resetToSpawn();
    updateExploreCamera(0, true);
    requestAnimationFrame(tick);
  } catch (error) {
    console.error("[松风棋馆] 3D 场景启动失败", error);
    failScene("云岛暂时未能展开，正在返回经典大厅…");
  }
}

function startLoading() {
  let progress = 7;
  els.sceneLoadingBar.style.width = progress + "%";
  loadTimer = setInterval(() => {
    if (!app.active && !app.classic) return;
    progress = Math.min(93, progress + 5 + Math.random() * 9);
    els.sceneLoadingBar.style.width = progress + "%";
  }, 120);
}

function finishLoading() {
  clearInterval(loadTimer);
  els.sceneLoadingBar.style.width = "100%";
  setTimeout(() => {
    if (!app.active) return;
    els.sceneLoading.classList.add("is-done");
    setTimeout(() => { if (els.sceneLoading) els.sceneLoading.hidden = true; }, 620);
    els.exploreHud.hidden = false;
    app.ready = true;
    updateExploreUi();
  }, 260);
}

function failScene(message) {
  clearInterval(loadTimer);
  app.active = false;
  if (els.sceneLoading) {
    const p = els.sceneLoading.querySelector(".scene-loading-card p");
    if (p) p.textContent = message;
    if (els.sceneSkipBtn) els.sceneSkipBtn.textContent = "进入经典大厅";
  }
  setTimeout(() => {
    if (!app.active) enterClassicMode();
  }, 1500);
}

function enterClassicMode() {
  if (app.classic) return;
  app.classic = true;
  app.active = false;
  releaseExploreInput();
  clearInterval(loadTimer);
  document.body.classList.remove("scene-mode", "scene-explore", "scene-playing", "scene-lobby-open");
  if (els.sceneRoot) els.sceneRoot.style.display = "none";
  if (els.sceneLoading) {
    els.sceneLoading.classList.add("is-done");
    els.sceneLoading.hidden = true;
  }
  if (els.sceneFade) els.sceneFade.classList.remove("is-on");
  if (els.exploreHud) els.exploreHud.hidden = true;
  if (els.exitHallBtn) els.exitHallBtn.hidden = true;
  if (els.modalExitHall) els.modalExitHall.hidden = true;
  if (els.lobbyBackToIsland) els.lobbyBackToIsland.hidden = true;
  if (els.lobbyView) els.lobbyView.hidden = false;
  try {
    if (window.WuziqiGame) {
      window.WuziqiGame.setSceneActive(true);
      window.WuziqiGame.closeTransientUI();
    }
  } catch (e) { /* ignore */ }
  try {
    if (window.WuziqiLobby) window.WuziqiLobby.openOverlay();
  } catch (e) { /* ignore */ }
}

/* ---------------- Three.js 初始化 ---------------- */

function setupRenderer() {
  renderer = new THREE.WebGLRenderer({
    canvas: els.sceneCanvas,
    antialias: true,
    alpha: false,
    powerPreference: "high-performance"
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.04;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(47, window.innerWidth / Math.max(1, window.innerHeight), 0.08, 300);
  camera.position.set(0, 3.1, 33);
}

function setupWorld() {
  exterior = createExterior({ reducedMotion: REDUCE_MOTION, mobile: HAS_TOUCH });
  scene.add(exterior.group);

  interior = createInterior({ reducedMotion: REDUCE_MOTION, mobile: HAS_TOUCH });
  interior.group.visible = false;
  scene.add(interior.group);

  selectCharacter(selectedCharacter());

  useExteriorAtmosphere();
  window.addEventListener("resize", onResize);
  window.addEventListener("orientationchange", onResize);
}

function selectCharacter(entry) {
  if (entry.id === characterId) return;
  if (!characters.has(entry.id)) characters.set(entry.id, entry.create());
  if (character) scene.remove(character.root);
  character = characters.get(entry.id);
  characterId = entry.id;
  character.root.name = entry.name;
  // The exterior shadow map covers the static garden. Each avatar carries a ground shadow.
  character.root.traverse((object) => { object.castShadow = false; });
  syncCharacterTransform();
  character.update(0.016, app.player.speed, 0, REDUCE_MOTION, app.player.jump);
  scene.add(character.root);
}

function useExteriorAtmosphere() {
  scene.fog = new THREE.Fog(0x7f90b5, 20, 111);
  scene.background = new THREE.Color(0x6a81a6);
  if (renderer) renderer.toneMappingExposure = 1.13;
}

function useInteriorAtmosphere() {
  scene.fog = new THREE.Fog(0x24180f, 5, 22);
  scene.background = new THREE.Color(0x150e09);
  if (renderer) renderer.toneMappingExposure = 1.0;
}

function onResize() {
  if (!renderer || !camera) return;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  camera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
  camera.updateProjectionMatrix();
  if (window.WuziqiGame && els.gameView && !els.gameView.hidden) window.WuziqiGame.resize();
}

/* ---------------- 玩家与镜头 ---------------- */

function resetToSpawn() {
  const p = app.player;
  p.pos.copy(exterior.spawn);
  p.pos.y = 0.015;
  p.yaw = Math.PI;
  p.targetYaw = Math.PI;
  p.speed = 0;
  p.turn = 0;
  p.jump = createJump();
  app.cam.yaw = 0;
  app.cam.pitch = 0.24;
  app.cam.dist = 5.9;
  app.cam.targetDist = 5.9;
  syncCharacterTransform();
  updateExploreCamera(0, true);
}

function syncCharacterTransform() {
  if (!character) return;
  character.root.position.set(app.player.pos.x, app.player.pos.y, app.player.pos.z);
  character.root.rotation.y = app.player.yaw;
}

function updateExploreCamera(dt, snap) {
  if (!camera) return;
  const p = app.player;
  const cam = app.cam;
  const k = snap ? 1 : 1 - Math.exp(-dt * 7);
  cam.dist += (cam.targetDist - cam.dist) * (snap ? 1 : 1 - Math.exp(-dt * 5));

  const horiz = Math.cos(cam.pitch) * cam.dist;
  const focusHeight = p.jump.grounded ? p.pos.y : p.pos.y - p.jump.height * (REDUCE_MOTION ? 1 : 0.72);
  DESIRED.set(
    p.pos.x + Math.sin(cam.yaw) * horiz,
    focusHeight + 0.73 + Math.sin(cam.pitch) * cam.dist,
    p.pos.z + Math.cos(cam.yaw) * horiz
  );
  if (DESIRED.y < 0.95) DESIRED.y = 0.95;

  FOCUS.set(p.pos.x, focusHeight + 1.33, p.pos.z);
  if (snap) {
    camera.position.copy(DESIRED);
    cam.look.copy(FOCUS);
  } else {
    camera.position.lerp(DESIRED, k);
    cam.look.lerp(FOCUS, 1 - Math.exp(-dt * 10));
  }
  camera.lookAt(cam.look);
}

function updateInteriorCamera(t) {
  if (!camera || !interior) return;
  const base = interior.cameraPos;
  const target = interior.cameraTarget;
  const breath = REDUCE_MOTION ? 0 : Math.sin(t * 0.62) * 0.017;
  if (REDUCE_MOTION) t = 0;
  camera.position.set(base.x + breath, base.y + Math.sin(t * 0.44) * 0.011, base.z + breath * 0.6);
  camera.lookAt(target.x, target.y + Math.sin(t * 0.35) * 0.006, target.z);
}

function snapExploreCamera() {
  updateExploreCamera(0, true);
}

function updatePlayer(dt) {
  const p = app.player;
  const cam = app.cam;
  const previousX = p.pos.x;
  const previousZ = p.pos.z;
  let ix = 0;
  let iz = 0;
  let vx = 0;
  let vz = 0;

  if (!sceneInputBlocked()) {
    if (app.keys.has("KeyW") || app.keys.has("ArrowUp")) iz += 1;
    if (app.keys.has("KeyS") || app.keys.has("ArrowDown")) iz -= 1;
    if (app.keys.has("KeyA") || app.keys.has("ArrowLeft")) ix -= 1;
    if (app.keys.has("KeyD") || app.keys.has("ArrowRight")) ix += 1;

    if (app.joystick.active) {
      ix += app.joystick.x;
      iz += -app.joystick.y;
    }
  }

  let len = Math.hypot(ix, iz);
  if (len < 0.12) {
    ix = 0;
    iz = 0;
    len = 0;
  }
  if (len > 1) {
    ix /= len;
    iz /= len;
    len = 1;
  }

  if (len > 0.01 && app.mode === "explore") {
    const forwardX = -Math.sin(cam.yaw);
    const forwardZ = -Math.cos(cam.yaw);
    const rightX = Math.cos(cam.yaw);
    const rightZ = -Math.sin(cam.yaw);
    let dx = forwardX * iz + rightX * ix;
    let dz = forwardZ * iz + rightZ * ix;
    const dLen = Math.hypot(dx, dz) || 1;
    dx /= dLen;
    dz /= dLen;

    const sprint = (app.keys.has("ShiftLeft") || app.keys.has("ShiftRight")) ? 1.6 : 1;
    const speed = 4.3 * sprint * Math.min(1, len + 0.12);
    vx = dx * speed;
    vz = dz * speed;

    p.targetYaw = Math.atan2(dx, dz);
  }

  movePlayer(p.pos, p.jump, vx, vz, dt, exterior);
  p.speed = Math.hypot(p.pos.x - previousX, p.pos.z - previousZ) / dt;
  p.turn = angleDelta(p.yaw, p.targetYaw) * (1 - Math.exp(-dt * 13));
  p.yaw += p.turn;
  syncCharacterTransform();
}

/* ---------------- 主循环 ---------------- */

function tick(now) {
  if (!app.active) return;
  if (!lastTick) lastTick = now;
  const dt = Math.min(0.05, Math.max(0.001, (now - lastTick) / 1000));
  lastTick = now;
  elapsedTime += dt;

  if (app.mode === "explore" || app.mode === "entering" || app.mode === "exiting") {
    updatePlayer(dt);
    character?.update(dt, app.player.speed, app.player.turn, REDUCE_MOTION, app.player.jump);
  }

  if (interior && interior.group.visible) {
    updateInteriorCamera(elapsedTime);
    interior.update(dt, elapsedTime);
  } else {
    updateExploreCamera(dt, false);
    if (character) character.root.visible = app.mode !== "playing";
  }

  if (exterior && exterior.group.visible) exterior.update(dt, elapsedTime);

  updateExploreUi();
  if (!els.sceneCharacterDialog?.open) renderer.render(scene, camera);

  if (!app.loadedOnce) {
    app.loadedOnce = true;
    finishLoading();
  }
  requestAnimationFrame(tick);
}

function updateExploreUi() {
  if (!app.ready || !els.interactPrompt) return;

  const p = app.player;
  const dx = p.pos.x - exterior.interact.x;
  const dz = p.pos.z - exterior.interact.z;
  app.nearDoor = Math.hypot(dx, dz) <= exterior.interact.radius;

  const blocked = sceneInputBlocked();
  if (blocked && (mouseLockRequested || mouseLookActive())) releaseExploreInput();
  const showPrompt = app.nearDoor && p.jump.grounded && !blocked;
  els.interactPrompt.hidden = !showPrompt;
  if (els.mobileInteractBtn) els.mobileInteractBtn.hidden = !(showPrompt && HAS_TOUCH);

  if (els.sceneJoystick) {
    const showJoy = HAS_TOUCH && !blocked && app.mode === "explore" &&
      !els.exploreHud.hidden;
    els.sceneJoystick.hidden = !showJoy;
    els.mobileJumpBtn.hidden = !showJoy;
    els.mobileJumpBtn.classList.toggle("in-air", !p.jump.grounded);
    if (!showJoy && app.joystick.active) resetJoystick();
  }

  if (els.exploreHint) {
    els.exploreHint.style.opacity = showPrompt && !mouseLookActive() && !mouseLockFailed ? "0" : "1";
  }
}

/* ---------------- 输入 ---------------- */

function mouseLookActive() {
  return document.pointerLockElement === els.sceneCanvas;
}

function updateMouseHint() {
  const hint = els.exploreHint;
  if (!hint) return;
  const locked = mouseLookActive();
  hint.classList.toggle("mouse-look-status", locked || mouseLockFailed);
  if (locked) {
    hint.textContent = "WASD 移动 · 空格跳跃 · Esc 释放鼠标";
  } else if (mouseLockFailed) {
    hint.textContent = els.sceneCanvas.requestPointerLock
      ? "鼠标锁定失败 · 点击画面重试"
      : "当前浏览器不支持鼠标视角 · WASD 移动";
  } else {
    hint.textContent = "点击画面控制视角 · WASD 移动 · 空格跳跃";
  }
}

function clearExploreInput() {
  app.keys.clear();
  app.player.jump.buffer = 0;
  app.drag.points.clear();
  app.drag.pinch = 0;
  resetJoystick();
}

function releaseExploreInput() {
  mouseLockRequested = false;
  clearExploreInput();
  if (mouseLookActive()) document.exitPointerLock();
}

function rotateExploreView(dx, dy, yawSpeed, pitchSpeed) {
  app.cam.yaw -= dx * yawSpeed;
  app.cam.pitch = THREE.MathUtils.clamp(app.cam.pitch + dy * pitchSpeed, 0.05, 0.78);
}

function setupInput() {
  document.addEventListener("keydown", (e) => {
    if (!app.active) return;
    if (isTypingTarget(e.target)) return;

    if (e.key === "Escape") {
      if (mouseLookActive() || mouseLockRequested) {
        releaseExploreInput();
        e.preventDefault();
        return;
      }
      if (els.exitHallDialog && !els.exitHallDialog.hidden) {
        closeExitDialog();
        e.preventDefault();
        return;
      }
      if (app.mode === "playing" && els.gameView && !els.gameView.classList.contains("online-mode")) {
        requestExitHall();
        e.preventDefault();
        return;
      }
      if (els.sceneHelpPanel && !els.sceneHelpPanel.hidden) {
        els.sceneHelpPanel.hidden = true;
        e.preventDefault();
        return;
      }
      if (app.lobbyOpen) {
        closeLobbyOverlay();
        e.preventDefault();
      }
      return;
    }

    if (app.mode === "explore" && !sceneInputBlocked()) {
      const interactive = !mouseLookActive() && e.target.closest?.("button, a, summary, [role=button]");
      if (e.code === "Space" && !interactive) {
        e.preventDefault();
        if (!e.repeat) requestJump(app.player.jump);
        return;
      }
      if (e.code === "KeyE" || (e.key === "Enter" && !interactive)) {
        if (app.nearDoor) {
          tryEnterHall();
          e.preventDefault();
        }
        return;
      }
      if (["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight",
        "ShiftLeft", "ShiftRight"].includes(e.code)) {
        if (!e.repeat) app.keys.add(e.code);
        e.preventDefault();
      }
    }
  });

  document.addEventListener("keyup", (e) => {
    app.keys.delete(e.code);
  });

  window.addEventListener("blur", releaseExploreInput);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) releaseExploreInput();
  });

  const canvas = els.sceneCanvas;
  if (!canvas) return;

  function reportMouseLockFailure() {
    if (!mouseLockRequested) return;
    mouseLockRequested = false;
    mouseLockFailed = true;
    updateMouseHint();
  }

  document.addEventListener("pointerlockerror", reportMouseLockFailure);
  document.addEventListener("pointerlockchange", () => {
    if (mouseLookActive()) {
      if (!mouseLockRequested || document.hidden || !document.hasFocus() || sceneInputBlocked()) {
        releaseExploreInput();
        return;
      }
      mouseLockFailed = false;
    } else {
      mouseLockRequested = false;
      clearExploreInput();
    }
    updateMouseHint();
  });
  document.addEventListener("mousemove", (e) => {
    if (mouseLockRequested && mouseLookActive() && !sceneInputBlocked()) {
      rotateExploreView(e.movementX, e.movementY, MOUSE_LOOK_SPEED, MOUSE_LOOK_SPEED);
    }
  });
  updateMouseHint();

  const drag = app.drag;
  canvas.addEventListener("pointerdown", (e) => {
    if (sceneInputBlocked() || (els.sceneHelpPanel && !els.sceneHelpPanel.hidden)) return;
    if (e.pointerType === "mouse") {
      if (e.button !== 0 || mouseLockRequested || mouseLookActive()) return;
      mouseLockRequested = true;
      try {
        if (canvas.requestPointerLock) canvas.requestPointerLock()?.catch(reportMouseLockFailure);
        else reportMouseLockFailure();
      } catch {
        reportMouseLockFailure();
      }
      return;
    }
    if (mouseLookActive() || drag.points.size >= 2) return;
    if (e.pointerType !== "touch" && e.pointerType !== "pen") return;
    try { canvas.setPointerCapture(e.pointerId); } catch (error) { /* 合成事件或指针已释放 */ }
    drag.points.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (drag.points.size === 2) {
      const [first, second] = drag.points.values();
      drag.pinch = Math.hypot(first.x - second.x, first.y - second.y);
      drag.pinchDist = app.cam.targetDist;
    }
  });

  canvas.addEventListener("pointermove", (e) => {
    const previous = drag.points.get(e.pointerId);
    if (!previous || mouseLookActive() || sceneInputBlocked()) return;
    drag.points.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (drag.points.size === 2) {
      const [first, second] = drag.points.values();
      const distance = Math.hypot(first.x - second.x, first.y - second.y);
      if (drag.pinch > 0) {
        app.cam.targetDist = THREE.MathUtils.clamp(drag.pinchDist * drag.pinch / Math.max(40, distance), 3.2, 10.5);
      }
      return;
    }
    rotateExploreView(e.clientX - previous.x, e.clientY - previous.y, 0.0052, 0.0042);
  });

  function endPointer(e) {
    drag.points.delete(e.pointerId);
  }
  canvas.addEventListener("pointerup", endPointer);
  canvas.addEventListener("pointercancel", endPointer);
  canvas.addEventListener("lostpointercapture", endPointer);

  canvas.addEventListener("wheel", (e) => {
    if (sceneInputBlocked()) return;
    e.preventDefault();
    app.cam.targetDist = Math.max(3.2, Math.min(10.5, app.cam.targetDist + e.deltaY * 0.0028));
  }, { passive: false });

  setupJoystick();
}

function setupJoystick() {
  const joy = els.sceneJoystick;
  if (!joy) return;
  const thumb = joy.querySelector(".joystick-thumb");

  function move(clientX, clientY) {
    const rect = joy.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const max = rect.width * 0.32;
    const d = Math.hypot(dx, dy);
    if (d > max) {
      dx = (dx / d) * max;
      dy = (dy / d) * max;
    }
    app.joystick.x = dx / max;
    app.joystick.y = dy / max;
    if (thumb) thumb.style.transform = "translate(" + (dx * 0.62) + "px," + (dy * 0.62) + "px)";
  }

  joy.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    e.stopPropagation();
    app.joystick.active = true;
    app.joystick.pointerId = e.pointerId;
    try { joy.setPointerCapture(e.pointerId); } catch (error) { /* 合成事件或指针已释放 */ }
    move(e.clientX, e.clientY);
  });

  joy.addEventListener("pointermove", (e) => {
    if (!app.joystick.active || e.pointerId !== app.joystick.pointerId) return;
    e.preventDefault();
    move(e.clientX, e.clientY);
  });

  function release(e) {
    if (e.pointerId !== app.joystick.pointerId) return;
    resetJoystick();
  }
  joy.addEventListener("pointerup", release);
  joy.addEventListener("pointercancel", release);
  joy.addEventListener("lostpointercapture", () => resetJoystick());
}

function resetJoystick() {
  app.joystick.active = false;
  app.joystick.pointerId = null;
  app.joystick.x = 0;
  app.joystick.y = 0;
  const joy = els.sceneJoystick;
  const thumb = joy && joy.querySelector(".joystick-thumb");
  if (thumb) thumb.style.transform = "translate(0px, 0px)";
}

/* ---------------- 场景切换 ---------------- */

function tryEnterHall() {
  if (sceneInputBlocked() || !app.nearDoor || !app.player.jump.grounded) return;
  beginEnterHall(null, false);
}

function enterHallFromLobby(mode) {
  if (!app.active) return;
  const picked = mode === "pve" ? "pve" : "pvp";

  if (app.mode === "playing") {
    forceCloseLobby();
    try { window.WuziqiGame.enterLocal(picked); } catch (e) { /* ignore */ }
    prepareLocalHall(picked, true);
    window.WuziqiGame.setSceneActive(true);
    resizeBoardSoon();
    return;
  }

  if (app.mode !== "explore" || app.busy) return;
  forceCloseLobby();
  beginEnterHall(picked, true);
}

async function beginEnterHall(presetMode, forceFresh) {
  if (!app.active || app.busy || app.mode !== "explore") return;
  app.busy = true;
  app.mode = "entering";
  releaseExploreInput();
  closeHelp();
  els.sceneFade.classList.add("is-on");
  if (els.interactPrompt) els.interactPrompt.hidden = true;
  if (els.mobileInteractBtn) els.mobileInteractBtn.hidden = true;

  await wait(560);
  if (!app.active) return;

  exterior.group.visible = false;
  interior.group.visible = true;
  if (character) character.root.visible = false;
  useInteriorAtmosphere();
  camera.position.copy(interior.cameraPos);
  camera.lookAt(interior.cameraTarget);

  let snapshot = null;
  try { snapshot = window.WuziqiGame.getSnapshot(); } catch (e) { /* ignore */ }

  let mode = presetMode;
  let fresh = !!presetMode || !!forceFresh;
  if (!mode) {
    if (!snapshot || snapshot.online || snapshot.mode === "online") {
      mode = "pvp";
      fresh = true;
    } else if (snapshot.status !== "playing") {
      // 终局（黑胜 / 白胜 / 平局）后再入馆，重新摆一局。
      mode = snapshot.mode === "pve" ? "pve" : "pvp";
      fresh = true;
    } else {
      mode = snapshot.mode === "pve" ? "pve" : "pvp";
      fresh = snapshot.moves === 0;
    }
  }

  try {
    if (fresh) window.WuziqiGame.enterLocal(mode);
    window.WuziqiGame.closeTransientUI();
  } catch (e) {
    console.warn("[松风棋馆] 进入本地棋局失败", e);
  }

  prepareLocalHall(mode, fresh);

  if (els.gameView) {
    els.gameView.hidden = false;
    els.gameView.classList.remove("online-mode");
  }
  if (els.onlinePanel) els.onlinePanel.hidden = true;
  if (els.exitHallBtn) els.exitHallBtn.hidden = false;
  if (els.modalExitHall) els.modalExitHall.hidden = false;
  document.body.classList.remove("scene-lobby-open", "scene-explore");
  document.body.classList.add("scene-playing");
  if (els.exploreHud) els.exploreHud.hidden = true;
  if (els.lobbyView) els.lobbyView.hidden = true;

  resizeBoardSoon();

  await wait(180);
  try { window.WuziqiGame.setSceneActive(true); } catch (e) { /* ignore */ }
  await wait(90);
  els.sceneFade.classList.remove("is-on");
  await wait(560);
  app.mode = "playing";
  app.busy = false;
}

function prepareLocalHall(mode, fresh) {
  if (els.gameRoomGlyph) els.gameRoomGlyph.textContent = "弈";
  if (els.gameRoomName) els.gameRoomName.textContent = "松风棋室";
  if (els.gameRoomMode) els.gameRoomMode.textContent = mode === "pve" ? "人机" : "双人";
  const subtitle = document.querySelector(".game-header .subtitle");
  if (subtitle) {
    subtitle.textContent = fresh
      ? "新局铺开 · 黑先 · 静心手谈"
      : "棋局留在案上 · 落子继续";
  }
}

function resizeBoardSoon() {
  if (!window.WuziqiGame) return;
  try { window.WuziqiGame.resize(); } catch (e) { /* ignore */ }
  requestAnimationFrame(() => {
    if (!window.WuziqiGame) return;
    try { window.WuziqiGame.resize(); } catch (e) { /* ignore */ }
    setTimeout(() => {
      if (window.WuziqiGame) {
        try { window.WuziqiGame.resize(); } catch (e) { /* ignore */ }
      }
    }, 80);
  });
  setTimeout(() => {
    if (window.WuziqiGame) {
      try { window.WuziqiGame.resize(); } catch (e) { /* ignore */ }
    }
  }, 240);
}

function requestExitHall() {
  if (!app.active || app.mode !== "playing" || app.busy) return;
  if (els.gameView && els.gameView.classList.contains("online-mode")) return;

  let snapshot = null;
  try { snapshot = window.WuziqiGame.getSnapshot(); } catch (e) { /* ignore */ }
  if (els.exitHallSub) {
    if (!snapshot || snapshot.moves === 0) {
      els.exitHallSub.textContent = "还没有落子。离开后，棋室会为你留着灯，下次入馆再摆一局。";
    } else if (snapshot.status === "playing") {
      els.exitHallSub.textContent = "棋局尚未终了。离开后棋局会留在案上，下次入馆可继续。";
    } else {
      els.exitHallSub.textContent = "本局已终了。离开后，下次入馆会重新摆棋。";
    }
  }
  if (els.exitHallDialog) els.exitHallDialog.hidden = false;
}

function closeExitDialog() {
  if (els.exitHallDialog) els.exitHallDialog.hidden = true;
}

function confirmExitHall() {
  if (!els.exitHallDialog || els.exitHallDialog.hidden) return;
  els.exitHallDialog.hidden = true;
  if (app.busy) return;
  exitHallToIsland();
}

async function exitHallToIsland() {
  if (!app.active || app.busy || app.mode !== "playing") return;
  app.busy = true;
  app.mode = "exiting";
  closeHelp();
  els.sceneFade.classList.add("is-on");
  await wait(560);
  if (!app.active) return;

  try {
    window.WuziqiGame.setSceneActive(false);
    window.WuziqiGame.closeTransientUI();
  } catch (e) { /* ignore */ }

  if (els.gameView) {
    els.gameView.hidden = true;
    els.gameView.classList.remove("online-mode");
  }
  if (els.exitHallBtn) els.exitHallBtn.hidden = true;
  if (els.modalExitHall) els.modalExitHall.hidden = true;
  document.body.classList.remove("scene-playing", "scene-lobby-open");
  document.body.classList.add("scene-explore");

  interior.group.visible = false;
  exterior.group.visible = true;
  if (character) character.root.visible = true;
  useExteriorAtmosphere();

  const ex = exterior.exit;
  const p = app.player;
  p.pos.set(ex.x, 0.015, ex.z);
  p.yaw = ex.yaw;
  p.targetYaw = ex.yaw;
  p.speed = 0;
  p.turn = 0;
  p.jump = createJump();
  app.cam.yaw = 0.18;
  app.cam.pitch = 0.24;
  app.cam.dist = 6.2;
  app.cam.targetDist = 6.2;
  syncCharacterTransform();
  snapExploreCamera();

  document.body.classList.add("scene-explore");
  if (els.exploreHud) els.exploreHud.hidden = false;

  await wait(120);
  els.sceneFade.classList.remove("is-on");
  await wait(560);
  app.mode = "explore";
  app.busy = false;
}

/* ---------------- 大厅覆盖层 ---------------- */

function openLobbyOverlay() {
  if (!app.active || app.busy || app.mode !== "explore") return;
  if (els.nickDialog && !els.nickDialog.hidden) return;
  closeHelp();
  releaseExploreInput();
  app.lobbyOpen = true;
  document.body.classList.add("scene-lobby-open");
  if (els.exploreHud) els.exploreHud.hidden = true;
  if (els.lobbyBackToIsland) els.lobbyBackToIsland.hidden = false;
  try {
    if (window.WuziqiLobby) window.WuziqiLobby.openOverlay();
  } catch (e) {
    console.warn("[松风棋馆] 打开联机大厅失败", e);
  }
}

function closeLobbyOverlay() {
  if (!app.active) return;
  app.lobbyOpen = false;
  document.body.classList.remove("scene-lobby-open");
  if (els.lobbyBackToIsland) els.lobbyBackToIsland.hidden = true;
  try {
    if (window.WuziqiLobby) window.WuziqiLobby.closeOverlay();
  } catch (e) { /* ignore */ }
  if (app.mode === "explore" && !app.busy) {
    if (els.exploreHud) els.exploreHud.hidden = false;
  }
}

function forceCloseLobby() {
  app.lobbyOpen = false;
  document.body.classList.remove("scene-lobby-open");
  if (els.lobbyBackToIsland) els.lobbyBackToIsland.hidden = true;
  try {
    if (window.WuziqiLobby) window.WuziqiLobby.closeOverlay();
  } catch (e) { /* ignore */ }
}

function setupShellObserver() {
  if (!els.lobbyView || !els.gameView) return;
  const schedule = () => {
    if (app.syncQueued) return;
    app.syncQueued = true;
    requestAnimationFrame(() => {
      app.syncQueued = false;
      syncShellState();
    });
  };
  shellObserver = new MutationObserver(schedule);
  shellObserver.observe(els.lobbyView, { attributes: true, attributeFilter: ["hidden", "class"] });
  shellObserver.observe(els.gameView, { attributes: true, attributeFilter: ["hidden", "class"] });
}

function syncShellState() {
  if (!app.active) return;
  const lobbyVisible = els.lobbyView && !els.lobbyView.hidden;
  const gameVisible = els.gameView && !els.gameView.hidden;

  if (gameVisible) {
    document.body.classList.add("scene-playing");
    document.body.classList.remove("scene-lobby-open", "scene-explore");
    app.lobbyOpen = false;
    if (els.exploreHud) els.exploreHud.hidden = true;
    if (els.interactPrompt) els.interactPrompt.hidden = true;
    if (els.sceneJoystick) els.sceneJoystick.hidden = true;
    if (els.mobileInteractBtn) els.mobileInteractBtn.hidden = true;
    if (els.lobbyBackToIsland) els.lobbyBackToIsland.hidden = true;
    return;
  }

  document.body.classList.remove("scene-playing");

  if (lobbyVisible) {
    if (app.mode === "explore") {
      app.lobbyOpen = true;
      document.body.classList.add("scene-lobby-open");
      if (els.exploreHud) els.exploreHud.hidden = true;
      if (els.lobbyBackToIsland) els.lobbyBackToIsland.hidden = false;
    }
    return;
  }

  document.body.classList.remove("scene-lobby-open");
  app.lobbyOpen = false;
  if (els.lobbyBackToIsland) els.lobbyBackToIsland.hidden = true;
  if (app.mode === "explore" && app.ready && !app.busy) {
    document.body.classList.add("scene-explore");
    if (els.exploreHud) els.exploreHud.hidden = false;
  }
}

/* ---------------- 界面与帮助 ---------------- */

function bindUi() {
  const characterDialog = els.sceneCharacterDialog;
  const preview = els.sceneCharacterPreview;
  els.sceneCharacterBtn.addEventListener("click", () => {
    if (sceneInputBlocked()) return;
    releaseExploreInput();
    closeHelp();
    preview.src = "character-gallery-anime.html?embed=1&character=" + characterId;
    characterDialog.showModal();
    updateExploreUi();
  });
  characterDialog.addEventListener("close", () => {
    preview.removeAttribute("src");
    els.sceneCharacterBtn.focus();
    updateExploreUi();
  });
  window.addEventListener("message", (event) => {
    if (event.origin !== location.origin || event.source !== preview.contentWindow || !characterDialog.open) return;
    if (event.data?.type === "wuziqi-close-roster") characterDialog.close();
    if (event.data?.type !== "wuziqi-select-character") return;
    const entry = roster.find(({ id }) => id === event.data.id);
    if (!entry) return;
    selectCharacter(entry);
    rememberCharacter(entry.id);
    characterDialog.close();
  });
  els.mobileJumpBtn.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "touch" && !sceneInputBlocked()) {
      event.preventDefault();
      requestJump(app.player.jump);
    }
  });
  els.mobileJumpBtn.addEventListener("click", (event) => {
    if (event.pointerType === "touch") return;
    if (!sceneInputBlocked()) requestJump(app.player.jump);
  });
  if (els.sceneLobbyBtn) els.sceneLobbyBtn.addEventListener("click", openLobbyOverlay);
  if (els.sceneClassicBtn) {
    els.sceneClassicBtn.addEventListener("click", () => {
      const url = new URL(window.location.href);
      url.searchParams.set("classic", "1");
      window.location.href = url.toString();
    });
  }
  if (els.sceneHelpBtn) {
    els.sceneHelpBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (!els.sceneHelpPanel) return;
      releaseExploreInput();
      els.sceneHelpPanel.hidden = !els.sceneHelpPanel.hidden;
    });
  }

  document.addEventListener("pointerdown", (e) => {
    if (!els.sceneHelpPanel || els.sceneHelpPanel.hidden) return;
    if (els.sceneHelpPanel.contains(e.target)) return;
    if (els.sceneHelpBtn && els.sceneHelpBtn.contains(e.target)) return;
    els.sceneHelpPanel.hidden = true;
  });

  if (els.interactPrompt) {
    els.interactPrompt.addEventListener("click", () => {
      if (app.nearDoor && !sceneInputBlocked()) tryEnterHall();
    });
  }
  if (els.mobileInteractBtn) {
    els.mobileInteractBtn.addEventListener("click", () => tryEnterHall());
  }
  if (els.exitStayBtn) els.exitStayBtn.addEventListener("click", closeExitDialog);
  if (els.exitConfirmBtn) els.exitConfirmBtn.addEventListener("click", confirmExitHall);
  if (els.exitHallDialog) {
    els.exitHallDialog.addEventListener("click", (e) => {
      if (e.target === els.exitHallDialog) closeExitDialog();
    });
  }
  if (els.modalExitHall) {
    els.modalExitHall.addEventListener("click", requestExitHall);
  }
}

function closeHelp() {
  if (els.sceneHelpPanel) els.sceneHelpPanel.hidden = true;
}

/* ---------------- 对外接口 ---------------- */

window.WuziqiScene = {
  isSceneMode() {
    return !!(app.active && !app.classic && document.body.classList.contains("scene-mode"));
  },
  enterHallFromLobby(mode) {
    enterHallFromLobby(mode);
  },
  requestExitHall() {
    requestExitHall();
  },
  closeLobbyOverlay() {
    closeLobbyOverlay();
  },
  openLobbyOverlay() {
    openLobbyOverlay();
  }
};

boot();

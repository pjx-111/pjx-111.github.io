(function () {
  "use strict";

  const BLACK = 1;
  const WHITE = 2;

  const SFX_VOLUME = 0.9;
  const MUSIC_DEFAULT_VOLUME = 0.25;

  const STORAGE = {
    soundsEnabled: "wuziqi.sfx.enabled",
    musicEnabled: "wuziqi.music.enabled",
    musicTrack: "wuziqi.music.track",
    musicVolume: "wuziqi.music.volume"
  };

  const MUSIC_TRACKS = [
    {
      id: "quanyue-hanxian",
      title: "泉月寒弦",
      artist: "本项目原创",
      url: "music/quanyue-hanxian.mp3",
      loopSeconds: 25.71428125,
      license: "CC0-1.0 or original-for-this-project",
      source: "original",
      attributionText: "Original music generated for this project"
    },
    {
      id: "shuangtian-guyan",
      title: "霜天孤雁",
      artist: "本项目原创",
      url: "music/shuangtian-guyan.mp3",
      loopSeconds: 27.27271875,
      license: "CC0-1.0 or original-for-this-project",
      source: "original",
      attributionText: "Original music generated for this project"
    },
    {
      id: "tiema-jinge",
      title: "铁马金戈",
      artist: "本项目原创",
      url: "music/tiema-jinge.mp3",
      loopSeconds: 26.66665625,
      license: "CC0-1.0 or original-for-this-project",
      source: "original",
      attributionText: "Original music generated for this project"
    },
    {
      id: "fenglei-yezhan",
      title: "风雷夜战",
      artist: "本项目原创",
      url: "music/fenglei-yezhan.mp3",
      loopSeconds: 27.6923125,
      license: "CC0-1.0 or original-for-this-project",
      source: "original",
      attributionText: "Original music generated for this project"
    }
  ];

  // LAME 编码延迟 576 样本 + MP3 解码延迟 529 样本（32 kHz）
  const MUSIC_ENCODER_DELAY = 1105 / 32000;

  let audioCtx = null;
  let sfxGain = null;
  let noiseBuffer = null;

  let soundsEnabled = true;
  let musicEnabled = true;
  let musicVolume = MUSIC_DEFAULT_VOLUME;
  let currentTrackId = MUSIC_TRACKS[0].id;
  let musicGain = null;
  let musicSource = null;
  let musicSourceDuration = 0;
  let musicOffset = 0;
  let musicStartedAt = 0;
  let musicIsPlaying = false;
  let musicActiveId = null;
  let musicPausedByVisibility = false;
  let musicFetchPromises = new Map();
  let musicBufferCache = new Map();
  let musicBufferPromises = new Map();
  let previewTimer = 0;
  let previewStopTimer = 0;
  let musicStatusEl = null;
  let musicSwitchToken = 0;
  let musicSwitchTimer = 0;

  function safeStorage() {
    try {
      return window.localStorage;
    } catch (e) {
      return null;
    }
  }

  function readPref(key, fallback) {
    const s = safeStorage();
    if (!s) return fallback;
    try {
      const v = s.getItem(key);
      return v == null ? fallback : v;
    } catch (e) {
      return fallback;
    }
  }

  function writePref(key, value) {
    const s = safeStorage();
    if (!s) return;
    try { s.setItem(key, String(value)); } catch (e) { /* ignore */ }
  }

  function restorePrefs() {
    soundsEnabled = readPref(STORAGE.soundsEnabled, "true") !== "false";
    musicEnabled = readPref(STORAGE.musicEnabled, "true") !== "false";
    const savedTrack = readPref(STORAGE.musicTrack, currentTrackId);
    if (MUSIC_TRACKS.some((t) => t.id === savedTrack)) currentTrackId = savedTrack;
    const savedVol = Number(readPref(STORAGE.musicVolume, MUSIC_DEFAULT_VOLUME));
    if (Number.isFinite(savedVol)) musicVolume = Math.max(0, Math.min(1, savedVol));
  }

  function currentTrack() {
    return MUSIC_TRACKS.find((t) => t.id === currentTrackId) || MUSIC_TRACKS[0];
  }

  function setStatus(text) {
    if (musicStatusEl) musicStatusEl.textContent = text || "";
  }

  function initAudio() {
    if (audioCtx) {
      if (audioCtx.state === "suspended") audioCtx.resume();
      return true;
    }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return false;
    try {
      audioCtx = new Ctx();
      sfxGain = audioCtx.createGain();
      sfxGain.gain.value = soundsEnabled ? SFX_VOLUME : 0;
      sfxGain.connect(audioCtx.destination);
      return true;
    } catch (e) {
      audioCtx = null;
      sfxGain = null;
      return false;
    }
  }

  async function unlockAudio() {
    if (!initAudio()) return;
    try {
      if (audioCtx.state === "suspended") await audioCtx.resume();
    } catch (e) { /* ignore */ }
    if (musicEnabled && !musicPausedByVisibility) startMusic(currentTrackId);
  }

  function getNoiseBuffer() {
    if (!audioCtx) return null;
    if (noiseBuffer) return noiseBuffer;
    const len = Math.floor(audioCtx.sampleRate * 0.12);
    const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    }
    noiseBuffer = buf;
    return buf;
  }

  /* ---------------- 游戏音效：只连 sfxGain ---------------- */
  function playStoneSound(color, delay) {
    if (!soundsEnabled) return;
    if (!initAudio()) return;
    if (!audioCtx || !sfxGain) return;
    const t0 = audioCtx.currentTime + Math.max(0, delay || 0);
    const buf = getNoiseBuffer();
    if (buf) {
      const src = audioCtx.createBufferSource();
      src.buffer = buf;
      const bp = audioCtx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = color === BLACK ? 720 : 1350;
      bp.Q.value = 0.8;
      const ng = audioCtx.createGain();
      ng.gain.setValueAtTime(0.0001, t0);
      ng.gain.exponentialRampToValueAtTime(color === BLACK ? 0.22 : 0.13, t0 + 0.006);
      ng.gain.exponentialRampToValueAtTime(0.001, t0 + 0.10);
      src.connect(bp).connect(ng).connect(sfxGain);
      src.start(t0);
      src.stop(t0 + 0.13);
    }

    const o = audioCtx.createOscillator();
    o.type = "sine";
    o.frequency.setValueAtTime(color === BLACK ? 215 : 480, t0);
    o.frequency.exponentialRampToValueAtTime(color === BLACK ? 145 : 340, t0 + 0.18);
    const og = audioCtx.createGain();
    og.gain.setValueAtTime(0.0001, t0);
    og.gain.exponentialRampToValueAtTime(color === BLACK ? 0.16 : 0.09, t0 + 0.012);
    og.gain.exponentialRampToValueAtTime(0.001, t0 + 0.26);
    o.connect(og).connect(sfxGain);
    o.start(t0);
    o.stop(t0 + 0.30);
  }

  function playWinSound() {
    if (!soundsEnabled) return;
    if (!initAudio()) return;
    if (!audioCtx || !sfxGain) return;
    const t0 = audioCtx.currentTime + 0.02;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      const start = t0 + i * 0.11;
      const o = audioCtx.createOscillator();
      o.type = "sine";
      o.frequency.value = f;
      const g = audioCtx.createGain();
      g.gain.setValueAtTime(0.0001, start);
      g.gain.exponentialRampToValueAtTime(0.095, start + 0.03);
      g.gain.exponentialRampToValueAtTime(0.001, start + 1.05);
      o.connect(g).connect(sfxGain);
      o.start(start);
      o.stop(start + 1.1);
    });
    const low = audioCtx.createOscillator();
    low.type = "sine";
    low.frequency.value = 130.81;
    const lg = audioCtx.createGain();
    lg.gain.setValueAtTime(0.0001, t0);
    lg.gain.exponentialRampToValueAtTime(0.055, t0 + 0.06);
    lg.gain.exponentialRampToValueAtTime(0.001, t0 + 1.6);
    low.connect(lg).connect(sfxGain);
    low.start(t0);
    low.stop(t0 + 1.65);
  }

  function playDrawSound() {
    if (!soundsEnabled) return;
    if (!initAudio()) return;
    if (!audioCtx || !sfxGain) return;
    const t0 = audioCtx.currentTime + 0.02;
    [246.94, 196.0].forEach((f, i) => {
      const start = t0 + i * 0.14;
      const o = audioCtx.createOscillator();
      o.type = "sine";
      o.frequency.value = f;
      const g = audioCtx.createGain();
      g.gain.setValueAtTime(0.0001, start);
      g.gain.exponentialRampToValueAtTime(0.08, start + 0.04);
      g.gain.exponentialRampToValueAtTime(0.001, start + 0.8);
      o.connect(g).connect(sfxGain);
      o.start(start);
      o.stop(start + 0.85);
    });
  }

  function setSoundEnabled(on) {
    soundsEnabled = !!on;
    writePref(STORAGE.soundsEnabled, soundsEnabled);
    const soundToggle = document.getElementById("soundToggle");
    if (soundToggle) soundToggle.checked = soundsEnabled;
    if (!initAudio()) return;
    if (!audioCtx || !sfxGain) return;
    sfxGain.gain.cancelScheduledValues(audioCtx.currentTime);
    sfxGain.gain.setTargetAtTime(soundsEnabled ? SFX_VOLUME : 0, audioCtx.currentTime, 0.02);
  }

  /* ---------------- 原创背景音乐：Web Audio 无缝循环 ---------------- */
  function trackById(id) {
    return MUSIC_TRACKS.find((t) => t.id === id) || MUSIC_TRACKS[0];
  }

  async function ensureMusicContext() {
    if (!initAudio() || !audioCtx) return false;
    if (audioCtx.state === "suspended") {
      try { await audioCtx.resume(); } catch (e) { return false; }
    }
    if (!musicGain) {
      musicGain = audioCtx.createGain();
      musicGain.gain.value = 0;
      musicGain.connect(audioCtx.destination);
    }
    return true;
  }

  function fetchTrackBytes(track) {
    if (musicFetchPromises.has(track.id)) return musicFetchPromises.get(track.id);
    const promise = fetch(track.url).then((res) => {
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.arrayBuffer();
    });
    musicFetchPromises.set(track.id, promise);
    promise.then(
      () => musicFetchPromises.delete(track.id),
      () => musicFetchPromises.delete(track.id)
    );
    return promise;
  }

  function loadMusicBuffer(track) {
    if (musicBufferCache.has(track.id)) {
      return Promise.resolve(musicBufferCache.get(track.id));
    }
    if (musicBufferPromises.has(track.id)) return musicBufferPromises.get(track.id);

    const promise = (async () => {
      if (!audioCtx) throw new Error("no audio context");
      const raw = await fetchTrackBytes(track);
      const buffer = await audioCtx.decodeAudioData(raw);
      if (!buffer || !buffer.length) throw new Error("empty audio");

      // LAME 会给 MP3 加约 34.5ms 的编码/解码延迟。
      // Chrome/Firefox 解码后保留这段几乎无声的延迟；Safari 等可能已经自动裁掉。
      // 比较开头 8ms 和延迟之后的音量：开头极轻说明延迟还在，循环时要跳过。
      let trimStart = 0;
      const channel = buffer.getChannelData(0);
      const headLength = Math.min(
        Math.floor(0.008 * buffer.sampleRate),
        buffer.length
      );
      const refStart = Math.floor(0.04 * buffer.sampleRate);
      const refLength = Math.max(
        0,
        Math.min(Math.floor(0.02 * buffer.sampleRate), buffer.length - refStart)
      );
      let headSum = 0;
      for (let i = 0; i < headLength; i++) headSum += channel[i] * channel[i];
      let refSum = 0;
      for (let i = refStart; i < refStart + refLength; i++) refSum += channel[i] * channel[i];
      const headRms = headLength ? Math.sqrt(headSum / headLength) : 0;
      const refRms = refLength ? Math.sqrt(refSum / refLength) : 0;
      if (headRms < 0.01 && headRms < refRms * 0.2) {
        trimStart = MUSIC_ENCODER_DELAY;
      }

      if (buffer.duration < trimStart + track.loopSeconds - 0.02) {
        throw new Error("audio shorter than loop");
      }

      const entry = { buffer, trimStart };
      musicBufferCache.set(track.id, entry);
      // 手机内存有限，最多保留两首已解码的曲子
      while (musicBufferCache.size > 2) {
        const oldest = musicBufferCache.keys().next().value;
        if (oldest === track.id) break;
        musicBufferCache.delete(oldest);
      }
      return entry;
    })();

    musicBufferPromises.set(track.id, promise);
    promise.then(
      () => musicBufferPromises.delete(track.id),
      () => musicBufferPromises.delete(track.id)
    );
    return promise;
  }

  function musicPosition() {
    if (!musicSource || !musicIsPlaying || !audioCtx || !musicSourceDuration) {
      return musicOffset;
    }
    const elapsed = audioCtx.currentTime - musicStartedAt;
    const pos = (musicOffset + elapsed) % musicSourceDuration;
    return pos < 0 ? pos + musicSourceDuration : pos;
  }

  function stopMusicSource() {
    if (!musicSource) return;
    const src = musicSource;
    musicSource = null;
    musicIsPlaying = false;
    try { src.stop(); } catch (e) { /* ignore */ }
    try { src.disconnect(); } catch (e) { /* ignore */ }
  }

  function holdMusicGain(now) {
    if (!musicGain) return;
    if (typeof musicGain.gain.cancelAndHoldAtTime === "function") {
      musicGain.gain.cancelAndHoldAtTime(now);
    } else {
      musicGain.gain.cancelScheduledValues(now);
      musicGain.gain.setValueAtTime(musicGain.gain.value, now);
    }
  }

  function fadeOutMusicSource(seconds) {
    if (!musicSource || !audioCtx || !musicGain) {
      stopMusicSource();
      return;
    }
    const src = musicSource;
    musicOffset = musicPosition();
    musicSource = null;
    musicIsPlaying = false;

    const now = audioCtx.currentTime;
    const fade = Math.max(0, Number(seconds) || 0);
    holdMusicGain(now);
    musicGain.gain.linearRampToValueAtTime(0, now + fade);
    try {
      src.stop(now + fade + 0.02);
    } catch (e) {
      try { src.stop(); } catch (e2) { /* ignore */ }
    }
    src.onended = () => {
      try { src.disconnect(); } catch (e) { /* ignore */ }
    };
  }

  function playMusicBuffer(track, entry, offset, fadeIn) {
    if (!audioCtx || !musicGain || !musicEnabled) return false;
    stopMusicSource();

    const buffer = entry.buffer;
    const loopStart = entry.trimStart;
    const loopEnd = Math.min(loopStart + track.loopSeconds, buffer.duration);
    const loopLength = loopEnd - loopStart;

    let startOffset = Number(offset);
    if (!Number.isFinite(startOffset)) startOffset = 0;
    if (startOffset >= loopLength) startOffset %= loopLength;
    startOffset = Math.max(0, Math.min(startOffset, loopLength - 0.05));

    const now = audioCtx.currentTime;
    const source = audioCtx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.loopStart = loopStart;
    source.loopEnd = loopEnd;
    source.connect(musicGain);

    musicSource = source;
    musicSourceDuration = loopLength;
    musicOffset = startOffset;
    musicStartedAt = now;
    musicIsPlaying = true;
    musicActiveId = track.id;

    const target = Math.max(0, Math.min(1, musicVolume));
    musicGain.gain.cancelScheduledValues(now);
    musicGain.gain.setValueAtTime(fadeIn ? 0 : target, now);
    if (fadeIn && target > 0) {
      musicGain.gain.linearRampToValueAtTime(target, now + 0.65);
    }

    try {
      source.start(now, loopStart + startOffset);
    } catch (e) {
      musicSource = null;
      musicIsPlaying = false;
      return false;
    }
    source.onended = () => {
      try { source.disconnect(); } catch (e) { /* ignore */ }
    };
    return true;
  }

  function applyMusicVolume() {
    if (!audioCtx || !musicGain) return;
    const now = audioCtx.currentTime;
    holdMusicGain(now);
    musicGain.gain.setTargetAtTime(musicEnabled ? musicVolume : 0, now, 0.02);
  }

  async function startMusic(trackId, options) {
    if (!musicEnabled) return false;
    const opts = options || {};
    const previousTrack = musicActiveId ? trackById(musicActiveId) : null;
    const track = trackById(trackId || currentTrackId);
    currentTrackId = track.id;
    writePref(STORAGE.musicTrack, currentTrackId);
    musicPausedByVisibility = false;

    // 手动选曲/恢复播放时取消旧的试听计划；试听自身用 preview:true 保留
    if (!opts.preview) {
      clearTimeout(previewTimer);
      previewTimer = 0;
    }
    clearTimeout(previewStopTimer);
    previewStopTimer = 0;

    // 任何新选择都作废上一轮还没完成的切曲
    const token = ++musicSwitchToken;
    musicSwitchTimer = 0;

    // 同一首且正在播放：不打断（浏览器挂起音频时顺手恢复）
    if (!opts.restart && musicActiveId === track.id && musicSource && musicIsPlaying) {
      const ready = await ensureMusicContext();
      if (ready && musicSource && musicIsPlaying) {
        setStatus("正在播放：" + track.title + " · 原创");
        return true;
      }
    }

    const ready = await ensureMusicContext();
    if (!ready || token !== musicSwitchToken || !musicEnabled) return false;

    let entry;
    try {
      setStatus("正在加载：" + track.title + " · 原创");
      entry = await loadMusicBuffer(track);
    } catch (e) {
      if (token !== musicSwitchToken) return false;
      if (previousTrack && previousTrack.id !== track.id) {
        currentTrackId = previousTrack.id;
        writePref(STORAGE.musicTrack, currentTrackId);
        const musicTrack = document.getElementById("musicTrack");
        if (musicTrack) musicTrack.value = currentTrackId;
        setStatus("音乐加载失败，已保留：" + previousTrack.title);
      } else {
        setStatus("音乐加载失败，游戏仍可正常玩");
      }
      return false;
    }
    if (token !== musicSwitchToken || !musicEnabled) return false;

    let offset = Number(opts.offset);
    if (!Number.isFinite(offset)) offset = 0;
    offset = Math.max(0, Math.min(offset, track.loopSeconds - 0.05));

    if (musicSource && musicIsPlaying) {
      fadeOutMusicSource(0.22);
      setStatus("正在切换：" + track.title);
      return await new Promise((resolve) => {
        musicSwitchTimer = setTimeout(() => {
          musicSwitchTimer = 0;
          if (token !== musicSwitchToken || !musicEnabled) {
            resolve(false);
            return;
          }
          const started = playMusicBuffer(track, entry, offset, true);
          if (started) setStatus("正在播放：" + track.title + " · 原创");
          resolve(started);
        }, 250);
      });
    }

    const started = playMusicBuffer(track, entry, offset, true);
    if (started) setStatus("正在播放：" + track.title + " · 原创");
    return started;
  }

  function stopMusic() {
    clearTimeout(previewTimer);
    previewTimer = 0;
    clearTimeout(previewStopTimer);
    previewStopTimer = 0;
    ++musicSwitchToken;
    stopMusicSource();
    musicOffset = 0;
    musicActiveId = null;
    if (audioCtx && musicGain) {
      const now = audioCtx.currentTime;
      musicGain.gain.cancelScheduledValues(now);
      musicGain.gain.setValueAtTime(0, now);
    }
  }

  function setMusicEnabled(on) {
    musicEnabled = !!on;
    writePref(STORAGE.musicEnabled, musicEnabled);
    const musicToggle = document.getElementById("musicToggle");
    if (musicToggle) musicToggle.checked = musicEnabled;

    if (!musicEnabled) {
      stopMusic();
      setStatus("背景音乐已关闭");
      return;
    }

    startMusic(currentTrackId, { offset: 0 });
  }

  function setMusicTrack(id) {
    currentTrackId = id;
    writePref(STORAGE.musicTrack, id);
    const musicTrack = document.getElementById("musicTrack");
    if (musicTrack) musicTrack.value = id;
    if (musicEnabled) {
      // 状态文字交给 startMusic，避免切曲加载期间误报“正在播放”
      startMusic(id, { offset: 0 });
    } else {
      setStatus("已选择：" + currentTrack().title + " · 原创");
    }
  }

  function setMusicVolume(v) {
    const n = Number(v);
    musicVolume = Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : MUSIC_DEFAULT_VOLUME;
    writePref(STORAGE.musicVolume, musicVolume);
    applyMusicVolume();
    const musicVolumeEl = document.getElementById("musicVolume");
    if (musicVolumeEl) musicVolumeEl.value = String(Math.round(musicVolume * 100));
  }

  async function previewMusic(ms) {
    if (!musicEnabled) {
      musicEnabled = true;
      writePref(STORAGE.musicEnabled, true);
      const musicToggle = document.getElementById("musicToggle");
      if (musicToggle) musicToggle.checked = true;
    }
    clearTimeout(previewTimer);
    previewTimer = 0;
    clearTimeout(previewStopTimer);
    previewStopTimer = 0;

    const title = currentTrack().title;
    const started = await startMusic(currentTrackId, {
      restart: true,
      offset: 0,
      preview: true
    });
    if (!started) return;

    previewTimer = setTimeout(() => {
      previewTimer = 0;
      fadeOutMusicSource(0.35);
      // 暂停用独立定时器，即使淡出被调音量等操作打断，试听到点也会停
      previewStopTimer = setTimeout(() => {
        previewStopTimer = 0;
        if (audioCtx && musicGain) {
          const now = audioCtx.currentTime;
          musicGain.gain.cancelScheduledValues(now);
          musicGain.gain.setValueAtTime(0, now);
        }
        setStatus("试听结束 · " + title);
      }, 380);
    }, ms || 8000);
  }

  function pauseMusicForVisibility() {
    clearTimeout(previewTimer);
    previewTimer = 0;
    clearTimeout(previewStopTimer);
    previewStopTimer = 0;
    ++musicSwitchToken;

    if (musicSource && audioCtx) musicOffset = musicPosition();
    stopMusicSource();
    if (audioCtx && musicGain) {
      const now = audioCtx.currentTime;
      musicGain.gain.cancelScheduledValues(now);
      musicGain.gain.setValueAtTime(0, now);
    }
  }

  function onVisibilityChange(hidden) {
    if (hidden) {
      musicPausedByVisibility = true;
      pauseMusicForVisibility();
    } else {
      musicPausedByVisibility = false;
      if (musicEnabled) startMusic(currentTrackId, { offset: musicOffset });
    }
  }

  function getMusicState() {
    return {
      enabled: musicEnabled,
      trackId: currentTrackId,
      activeTrackId: musicActiveId,
      volume: musicVolume,
      playing: musicIsPlaying,
      position: musicSource ? musicPosition() : musicOffset,
      duration: currentTrack().loopSeconds,
      contextState: audioCtx ? audioCtx.state : null,
      gain: musicGain ? musicGain.gain.value : null,
      bufferCached: musicBufferCache.has(currentTrackId),
      src: currentTrack().url
    };
  }

  function initUI() {
    restorePrefs();

    const soundToggle = document.getElementById("soundToggle");
    const musicToggle = document.getElementById("musicToggle");
    const musicTrack = document.getElementById("musicTrack");
    const musicVolumeEl = document.getElementById("musicVolume");
    const musicPreview = document.getElementById("musicPreview");
    musicStatusEl = document.getElementById("musicStatus");

    if (soundToggle) {
      soundToggle.checked = soundsEnabled;
      soundToggle.addEventListener("change", () => setSoundEnabled(soundToggle.checked));
    }

    if (musicToggle) {
      musicToggle.checked = musicEnabled;
      musicToggle.addEventListener("change", () => setMusicEnabled(musicToggle.checked));
    }

    if (musicTrack) {
      // 用 HTML 静态 options；这里同步选中项
      musicTrack.value = currentTrackId;
      musicTrack.addEventListener("change", () => setMusicTrack(musicTrack.value));
    }

    if (musicVolumeEl) {
      musicVolumeEl.value = String(Math.round(musicVolume * 100));
      musicVolumeEl.addEventListener("input", () => setMusicVolume(Number(musicVolumeEl.value) / 100));
    }

    if (musicPreview) {
      musicPreview.addEventListener("click", () => previewMusic(8000));
    }

    if (musicEnabled) {
      setStatus("点击页面后开始 · " + currentTrack().title + " · 原创");
    } else {
      setStatus("背景音乐已关闭");
    }

    // 浏览器 autoplay 策略：必须用户手势后才能播放；不影响游戏音效。
    document.addEventListener("pointerdown", unlockAudio, { once: true });
    document.addEventListener("keydown", unlockAudio, { once: true });
    document.addEventListener("touchend", unlockAudio, { once: true });
  }

  window.WuziqiAudio = {
    MUSIC_TRACKS,
    initAudio,
    unlockAudio,
    playStoneSound,
    playWinSound,
    playDrawSound,
    setSoundEnabled,
    setMusicEnabled,
    setMusicTrack,
    setMusicVolume,
    startMusic,
    stopMusic,
    previewMusic,
    onVisibilityChange,
    getMusicState,
    initUI
  };
})();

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
      url: "music/quanyue-hanxian.wav",
      fallbackUrl: "music/quanyue-hanxian.wav",
      license: "CC0-1.0 or original-for-this-project",
      source: "original",
      attributionText: "Original music generated for this project"
    },
    {
      id: "shuangtian-guyan",
      title: "霜天孤雁",
      artist: "本项目原创",
      url: "music/shuangtian-guyan.wav",
      fallbackUrl: "music/shuangtian-guyan.wav",
      license: "CC0-1.0 or original-for-this-project",
      source: "original",
      attributionText: "Original music generated for this project"
    },
    {
      id: "tiema-jinge",
      title: "铁马金戈",
      artist: "本项目原创",
      url: "music/tiema-jinge.wav",
      fallbackUrl: "music/tiema-jinge.wav",
      license: "CC0-1.0 or original-for-this-project",
      source: "original",
      attributionText: "Original music generated for this project"
    },
    {
      id: "fenglei-yezhan",
      title: "风雷夜战",
      artist: "本项目原创",
      url: "music/fenglei-yezhan.wav",
      fallbackUrl: "music/fenglei-yezhan.wav",
      license: "CC0-1.0 or original-for-this-project",
      source: "original",
      attributionText: "Original music generated for this project"
    }
  ];

  let audioCtx = null;
  let sfxGain = null;
  let noiseBuffer = null;

  let soundsEnabled = true;
  let musicEnabled = true;
  let musicVolume = MUSIC_DEFAULT_VOLUME;
  let currentTrackId = MUSIC_TRACKS[0].id;
  let musicAudio = null;
  let musicPausedByVisibility = false;
  let previewTimer = 0;
  let musicStatusEl = null;
  let musicFadeTimer = 0;
  let musicFadeToken = 0;
  let musicSwitchToken = 0;
  let musicSwitchTimer = 0;
  let previewStopTimer = 0;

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

  /* ---------------- 原创背景音乐：独立于游戏音效 ---------------- */
  function ensureMusicAudio() {
    if (musicAudio) return musicAudio;
    musicAudio = document.createElement("audio");
    musicAudio.loop = true;
    musicAudio.preload = "auto";
    musicAudio.volume = musicVolume;
    musicAudio.addEventListener("error", () => {
      setStatus("音乐加载失败，游戏仍可正常玩");
    });
    musicAudio.addEventListener("canplay", () => {
      // 正在播放时保留“正在播放”，避免网络慢时状态被“已加载”覆盖
      if (musicAudio.paused && musicEnabled && !musicPausedByVisibility) {
        setStatus("已加载：" + currentTrack().title);
      }
    });
    return musicAudio;
  }

  function cancelMusicFade() {
    musicFadeToken += 1;
    if (musicFadeTimer) {
      clearInterval(musicFadeTimer);
      musicFadeTimer = 0;
    }
  }

  function fadeMusicTo(target, duration) {
    if (!musicAudio) return;
    cancelMusicFade();
    const token = musicFadeToken;
    const from = musicAudio.volume;
    const to = Math.max(0, Math.min(1, Number(target) || 0));
    const ms = Math.max(0, Number(duration) || 0);

    if (ms === 0 || Math.abs(to - from) < 0.004) {
      musicAudio.volume = to;
      return;
    }

    const start = performance.now();
    const step = () => {
      if (token !== musicFadeToken) return;
      const k = Math.min(1, (performance.now() - start) / ms);
      musicAudio.volume = from + (to - from) * k;
      if (k >= 1) {
        clearInterval(musicFadeTimer);
        musicFadeTimer = 0;
      }
    };
    // 用 setInterval 而不是 requestAnimationFrame：
    // 后台标签页里 rAF 会被暂停，切曲可能永远卡在“正在切换”。
    musicFadeTimer = setInterval(step, 20);
    step();
  }

  function applyMusicVolume() {
    if (!musicAudio) return;
    cancelMusicFade();
    musicAudio.volume = musicEnabled ? musicVolume : 0;
  }

  function startMusic(trackId) {
    if (!musicEnabled) return;
    const id = trackId || currentTrackId;
    const track = MUSIC_TRACKS.find((t) => t.id === id) || MUSIC_TRACKS[0];
    currentTrackId = track.id;
    writePref(STORAGE.musicTrack, currentTrackId);

    // 用户重新选曲/恢复播放时，取消“试听结束”的暂停
    clearTimeout(previewStopTimer);
    previewStopTimer = 0;

    const audio = ensureMusicAudio();
    musicPausedByVisibility = false;

    // 任何新选择都作废上一轮还没完成的切曲
    const token = ++musicSwitchToken;
    clearTimeout(musicSwitchTimer);
    musicSwitchTimer = 0;

    // 同一首：继续播放 / 从暂停处恢复
    if (audio.src && audio.src.endsWith(track.url)) {
      audio.loop = true;
      audio.play().then(() => {
        if (token !== musicSwitchToken) return;
        setStatus("正在播放：" + track.title + " · 原创");
      }).catch(() => {
        if (token !== musicSwitchToken) return;
        setStatus("点击页面后播放 · " + track.title);
      });
      fadeMusicTo(musicVolume, 400);
      return;
    }

    const switchNow = () => {
      if (token !== musicSwitchToken) return;
      audio.pause();
      audio.src = track.url;
      audio.load();
      audio.loop = true;
      audio.volume = 0;
      audio.play().then(() => {
        if (token !== musicSwitchToken) return;
        setStatus("正在播放：" + track.title + " · 原创");
      }).catch(() => {
        if (token !== musicSwitchToken) return;
        setStatus("点击页面后播放 · " + track.title);
      });
      fadeMusicTo(musicVolume, 650);
    };

    // 首次播放、暂停状态或还没加载过：直接换源并淡入
    if (audio.paused || !audio.src) {
      switchNow();
      return;
    }

    // 正在播放时切曲：先淡出旧曲，再换源淡入新曲。
    // 换源用定时器而不是淡出回调，调音量打断淡出时也不会卡在“正在切换”。
    setStatus("正在切换：" + track.title);
    fadeMusicTo(0, 220);
    musicSwitchTimer = setTimeout(() => {
      musicSwitchTimer = 0;
      switchNow();
    }, 230);
  }

  function stopMusic() {
    clearTimeout(previewTimer);
    previewTimer = 0;
    clearTimeout(previewStopTimer);
    previewStopTimer = 0;
    clearTimeout(musicSwitchTimer);
    musicSwitchTimer = 0;
    ++musicSwitchToken;
    cancelMusicFade();
    if (musicAudio) {
      musicAudio.pause();
      musicAudio.currentTime = 0;
    }
  }

  function setMusicEnabled(on) {
    musicEnabled = !!on;
    writePref(STORAGE.musicEnabled, musicEnabled);
    const musicToggle = document.getElementById("musicToggle");
    if (musicToggle) musicToggle.checked = musicEnabled;

    if (!musicEnabled) {
      stopMusic();
      if (musicAudio) musicAudio.volume = 0;
      setStatus("背景音乐已关闭");
      return;
    }

    // 从 0 开始淡入，避免突然出声
    if (musicAudio) musicAudio.volume = 0;
    startMusic(currentTrackId);
  }

  function setMusicTrack(id) {
    currentTrackId = id;
    writePref(STORAGE.musicTrack, id);
    const musicTrack = document.getElementById("musicTrack");
    if (musicTrack) musicTrack.value = id;
    if (musicEnabled) {
      // 状态文字交给 startMusic，避免切曲淡出期间误报“正在播放”
      startMusic(id);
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

  function previewMusic(ms) {
    if (!musicEnabled) {
      musicEnabled = true;
      writePref(STORAGE.musicEnabled, true);
      const musicToggle = document.getElementById("musicToggle");
      if (musicToggle) musicToggle.checked = true;
      if (musicAudio) musicAudio.volume = 0;
    }
    if (musicAudio) {
      cancelMusicFade();
      musicAudio.volume = 0;
      musicAudio.currentTime = 0;
    }
    startMusic(currentTrackId);
    clearTimeout(previewTimer);
    previewTimer = setTimeout(() => {
      const title = currentTrack().title;
      fadeMusicTo(0, 350);
      // 暂停用独立定时器，即使淡出被调音量等操作打断，试听到点也会停
      clearTimeout(previewStopTimer);
      previewStopTimer = setTimeout(() => {
        previewStopTimer = 0;
        if (musicAudio) musicAudio.pause();
        setStatus("试听结束 · " + title);
      }, 360);
    }, ms || 8000);
  }

  function onVisibilityChange(hidden) {
    if (hidden) {
      musicPausedByVisibility = true;
      clearTimeout(musicSwitchTimer);
      musicSwitchTimer = 0;
      cancelMusicFade();
      if (musicAudio && !musicAudio.paused) musicAudio.pause();
    } else {
      musicPausedByVisibility = false;
      if (musicEnabled) {
        if (musicAudio) musicAudio.volume = 0;
        startMusic(currentTrackId);
      }
    }
  }

  function getMusicState() {
    return {
      enabled: musicEnabled,
      trackId: currentTrackId,
      volume: musicVolume,
      src: musicAudio ? musicAudio.currentSrc : null,
      paused: musicAudio ? musicAudio.paused : null,
      audioVolume: musicAudio ? musicAudio.volume : null,
      currentTime: musicAudio ? musicAudio.currentTime : null,
      duration: musicAudio && Number.isFinite(musicAudio.duration)
        ? musicAudio.duration : null,
      readyState: musicAudio ? musicAudio.readyState : null,
      error: musicAudio && musicAudio.error ? musicAudio.error.code : null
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

#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
原创古风音乐 v2：琵琶风格小样

设计目标
- 慢速琵琶：物理建模拨弦、泛音、长混响、留白
- 快速琵琶：轮指、扫弦、煞弦、战鼓
- 所有旋律均为本项目原创，不复制任何现有乐曲的旋律或录音

输出
- music/preview/01-quanyue-hanxian.wav  《泉月寒弦》琵琶 · 静
- music/preview/02-shuangtian-guyan.wav 《霜天孤雁》琵琶 + 低音 · 远
- music/preview/03-tiema-jinge.wav      《铁马金戈》琵琶 · 燃
- music/preview/04-fenglei-yezhan.wav   《风雷夜战》琵琶 + 战鼓 · 烈

这些只是 12~15 秒小样，不会覆盖游戏正在使用的 music/*.wav。
"""

from __future__ import annotations

import math
import os

import numpy as np
from scipy import signal
from scipy.io import wavfile
from scipy.ndimage import maximum_filter1d

SR = 32000
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, "music", "preview")

# ---------------------------------------------------------------------------
# 基础工具
# ---------------------------------------------------------------------------

NOTE_PC = {
    "C": 0, "C#": 1, "Db": 1,
    "D": 2, "D#": 3, "Eb": 3,
    "E": 4, "F": 5, "F#": 6, "Gb": 6,
    "G": 7, "G#": 8, "Ab": 8,
    "A": 9, "A#": 10, "Bb": 10,
    "B": 11,
}


def nf(name: str) -> float:
    """音名转频率，例如 A4 -> 440.0，D4 -> 293.66。"""
    name = name.strip()
    pc = name[:-1]
    octave = int(name[-1])
    midi = 12 * (octave + 1) + NOTE_PC[pc]
    return 440.0 * (2.0 ** ((midi - 69) / 12.0))


def add(buf: np.ndarray, sig: np.ndarray, start_sec: float) -> None:
    """把一段音频叠加到缓冲区。"""
    i = int(round(start_sec * SR))
    if i < 0 or i >= len(buf):
        return
    n = min(len(sig), len(buf) - i)
    if n > 0:
        buf[i:i + n] += sig[:n]


def lowpass(x: np.ndarray, cutoff: float, order: int = 2) -> np.ndarray:
    cutoff = max(20.0, min(float(cutoff), SR * 0.49))
    sos = signal.butter(order, cutoff / (SR * 0.5), btype="low", output="sos")
    return signal.sosfilt(sos, x)


def highpass(x: np.ndarray, cutoff: float, order: int = 2) -> np.ndarray:
    cutoff = max(10.0, min(float(cutoff), SR * 0.49))
    sos = signal.butter(order, cutoff / (SR * 0.5), btype="high", output="sos")
    return signal.sosfilt(sos, x)


def bandpass(x: np.ndarray, low: float, high: float, order: int = 2) -> np.ndarray:
    low = max(10.0, float(low))
    high = min(float(high), SR * 0.49)
    if high <= low:
        return x
    sos = signal.butter(order, [low / (SR * 0.5), high / (SR * 0.5)],
                        btype="band", output="sos")
    return signal.sosfilt(sos, x)


def peaking_eq(x: np.ndarray, f0: float, q: float, gain_db: float) -> np.ndarray:
    """简易峰值 EQ，用来做琴筒/琴腔的共鸣。"""
    if abs(gain_db) < 1e-6:
        return x
    amp = 10.0 ** (gain_db / 40.0)
    w0 = 2.0 * math.pi * f0 / SR
    alpha = math.sin(w0) / (2.0 * q)
    b0 = 1.0 + alpha * amp
    b1 = -2.0 * math.cos(w0)
    b2 = 1.0 - alpha * amp
    a0 = 1.0 + alpha / amp
    a1 = -2.0 * math.cos(w0)
    a2 = 1.0 - alpha / amp
    b = np.array([b0, b1, b2]) / a0
    a = np.array([1.0, a1 / a0, a2 / a0])
    return signal.lfilter(b, a, x)


def soft_clip(x: np.ndarray, drive: float = 1.25) -> np.ndarray:
    return np.tanh(x * drive)


# ---------------------------------------------------------------------------
# 混响：合成脉冲响应 + FFT 卷积
# ---------------------------------------------------------------------------

def make_ir(seconds: float = 2.8, decay: float = 2.0,
            predelay: float = 0.018, seed: int = 1,
            tone: float = 6200.0) -> np.ndarray:
    """生成一段指数衰减的立体声混响脉冲响应，单位能量归一化。"""
    rng = np.random.default_rng(seed)
    n = max(1, int(seconds * SR))
    t = np.arange(n) / SR
    noise = rng.standard_normal(n)
    noise = lowpass(noise, tone, order=2)
    ir = noise * np.exp(-t * decay)
    ir -= float(np.mean(ir))

    # 几个很轻的早期反射，让空间不是一条“噪声尾巴”
    for delay, gain in ((0.011, 0.20), (0.019, 0.14), (0.031, 0.10)):
        idx = int(delay * SR)
        if idx < n:
            ir[idx] += gain

    pre = max(0, int(predelay * SR))
    if pre:
        ir = np.concatenate([np.zeros(pre, dtype=np.float64), ir])

    energy = float(np.sum(ir * ir))
    if energy > 1e-12:
        ir /= math.sqrt(energy)
    return ir


def lookahead_limit(stereo: np.ndarray, ceiling: float = 0.78,
                    lookahead: float = 0.010,
                    release: float = 0.10) -> np.ndarray:
    """带预读的峰值限制器：在尖峰到来前先降增益，避免削波。"""
    if len(stereo) == 0:
        return stereo
    la = max(1, int(lookahead * SR))
    peak = maximum_filter1d(np.max(np.abs(stereo), axis=1),
                            size=la * 2 + 1, mode="nearest")
    target_gain = np.minimum(1.0, ceiling / (peak + 1e-9))

    a = math.exp(-1.0 / (release * SR))
    # 从第一个目标增益开始，避免开头几毫秒被滤成 0
    zi = np.array([a * target_gain[0]], dtype=np.float64)
    smooth, _ = signal.lfilter([1.0 - a], [1.0, -a], target_gain, zi=zi)
    gain = np.minimum(target_gain, smooth)
    return stereo * gain[:, None]


def master_stereo(stereo: np.ndarray, target_rms: float = 0.16,
                  threshold: float = 0.25, ratio: float = 2.0,
                  attack: float = 0.010, release: float = 0.20,
                  limit_ceiling: float = 0.78) -> np.ndarray:
    """轻压缩 + 预读限幅 + RMS 对齐。

    压缩负责让持续音更饱满，限幅负责压住琵琶拨弦和战鼓的瞬间尖峰。
    """
    mono = stereo.mean(axis=1)
    p = mono * mono

    a_fast = math.exp(-1.0 / (attack * SR))
    a_slow = math.exp(-1.0 / (release * SR))
    env_fast = np.sqrt(signal.lfilter([1.0 - a_fast], [1.0, -a_fast], p))
    env_slow = np.sqrt(signal.lfilter([1.0 - a_slow], [1.0, -a_slow], p))
    env = np.maximum(env_fast, env_slow)

    gain = np.ones_like(env)
    mask = env > threshold
    gain[mask] = (threshold / env[mask]) ** (1.0 - 1.0 / ratio)

    ag = math.exp(-1.0 / (0.006 * SR))
    zi = np.array([ag * gain[0]], dtype=np.float64)
    gain, _ = signal.lfilter([1.0 - ag], [1.0, -ag], gain, zi=zi)

    out = stereo * gain[:, None]
    out = lookahead_limit(out, ceiling=limit_ceiling,
                          lookahead=0.010, release=0.10)

    rms = float(np.sqrt(np.mean(out * out)))
    g = target_rms / (rms + 1e-9)
    peak = float(np.max(np.abs(out)))
    if peak * g > 0.94:
        g = 0.94 / peak
    out *= g

    peak = float(np.max(np.abs(out)))
    if peak > 0.94:
        out *= 0.94 / peak
    return out


def finalize(mono: np.ndarray, total_sec: float, *,
             wet: float = 0.30, decay: float = 2.2,
             seed: int = 1, fade_in: float = 0.02,
             fade_out: float = 0.25, tone: float = 6200.0,
             target_rms: float = 0.16, comp_threshold: float = 0.20,
             comp_ratio: float = 2.8, comp_attack: float = 0.006,
             comp_release: float = 0.16,
             limit_ceiling: float = 0.78) -> np.ndarray:
    """加混响、轻压缩、RMS 对齐，输出立体声。"""
    n = int(total_sec * SR)
    if len(mono) < n:
        mono = np.pad(mono, (0, n - len(mono)))
    else:
        mono = mono[:n]

    mono = highpass(mono, 35.0)
    ir_l = make_ir(2.8, decay, seed=seed, tone=tone)
    ir_r = make_ir(2.8, decay, seed=seed + 1, tone=tone)
    wet_l = signal.fftconvolve(mono, ir_l)[:n]
    wet_r = signal.fftconvolve(mono, ir_r)[:n]

    out_l = mono + wet_l * wet
    out_r = mono + wet_r * wet
    stereo = master_stereo(np.stack([out_l, out_r], axis=1),
                           target_rms=target_rms,
                           threshold=comp_threshold,
                           ratio=comp_ratio,
                           attack=comp_attack,
                           release=comp_release,
                           limit_ceiling=limit_ceiling)
    out_l = stereo[:, 0]
    out_r = stereo[:, 1]

    a = min(n, max(1, int(fade_in * SR)))
    if a > 0:
        ramp = np.linspace(0.0, 1.0, a)
        out_l[:a] *= ramp
        out_r[:a] *= ramp

    r = min(n, max(1, int(fade_out * SR)))
    if r > 0:
        ramp = np.linspace(1.0, 0.0, r)
        out_l[-r:] *= ramp
        out_r[-r:] *= ramp

    return np.stack([out_l, out_r], axis=1)


# ---------------------------------------------------------------------------
# 二胡：加法合成 + 滑音 + 揉弦 + 运弓噪声
# ---------------------------------------------------------------------------

def erhu_note(freq: float, dur: float, amp: float = 1.0, *,
              prev_freq: float | None = None, glide: float = 0.0,
              vib_rate: float = 5.4, vib_depth: float = 0.007,
              vib_delay: float = 0.22, attack: float = 0.09,
              release: float = 0.28,
              bend_points: list[tuple[float, float]] | None = None,
              seed: int = 0) -> np.ndarray:
    """一个二胡音。

    bend_points: [(秒, 半音偏移), ...]，用来做哭腔、上滑、下滑。
    """
    n = max(1, int(dur * SR))
    t = np.arange(n) / SR
    rng = np.random.default_rng(seed)

    # 音高曲线
    f = np.full(n, float(freq), dtype=np.float64)
    if prev_freq and glide > 0:
        k = min(n, max(2, int(glide * SR)))
        u = np.linspace(0.0, 1.0, k)
        u = u * u * (3.0 - 2.0 * u)          # smoothstep，滑音更自然
        f[:k] = prev_freq * (freq / prev_freq) ** u

    if bend_points:
        pts = sorted(bend_points, key=lambda p: p[0])
        times = np.array([p[0] for p in pts], dtype=np.float64)
        semis = np.array([p[1] for p in pts], dtype=np.float64)
        f *= 2.0 ** (np.interp(t, times, semis,
                               left=semis[0], right=semis[-1]) / 12.0)

    # 揉弦：延迟进入、结尾收掉
    vib_env = np.clip((t - vib_delay) / 0.35, 0.0, 1.0)
    vib_env *= np.clip((dur - t) / 0.20, 0.0, 1.0)
    f *= 1.0 + vib_depth * vib_env * np.sin(
        2.0 * math.pi * vib_rate * t + rng.uniform(0.0, 2.0 * math.pi))

    # 极轻的音高漂移 + 起音“压弦”
    f *= 1.0 + 0.0006 * np.sin(
        2.0 * math.pi * 0.23 * t + rng.uniform(0.0, 2.0 * math.pi))
    f *= 1.0 - 0.0035 * np.exp(-t / 0.05)

    phase = 2.0 * math.pi * np.cumsum(f) / SR

    # 谐波堆叠；在 720 / 1550 / 2950 Hz 附近做琴筒共鸣。
    # 高频收得比上一版更快，避免“电子弦乐”的刺耳感。
    sig = np.zeros(n, dtype=np.float64)
    h_max = min(30, max(1, int(6500.0 / max(freq, 1.0))))
    for h in range(1, h_max + 1):
        fh = h * freq
        a = 1.0 / (h ** 1.30)
        a *= (1.0
              + 0.85 * math.exp(-((fh - 720.0) / 260.0) ** 2)
              + 0.55 * math.exp(-((fh - 1550.0) / 450.0) ** 2)
              + 0.28 * math.exp(-((fh - 2950.0) / 850.0) ** 2))
        if h % 2 == 0:
            a *= 0.86
        sig += a * np.sin(h * phase + rng.uniform(0.0, 2.0 * math.pi))
    sig /= 2.2

    # 运弓噪声：持续的一点松香摩擦 + 起弓时极短的擦弦声
    bow = rng.standard_normal(n)
    bow = bandpass(bow, 600.0, 3600.0)
    bow *= 0.020
    bow_attack = highpass(rng.standard_normal(n), 1800.0)
    bow_attack *= np.exp(-t / 0.018) * 0.030

    # 包络：慢起音、自然收尾、轻微呼吸
    env = np.ones(n, dtype=np.float64)
    a_n = max(1, int(attack * SR))
    env[:a_n] = np.linspace(0.0, 1.0, a_n) ** 1.4
    r_n = max(1, int(release * SR))
    env[-r_n:] *= np.linspace(1.0, 0.0, r_n) ** 1.1
    # 起弓的一点“咬弦”，以及长音的自然衰减
    env *= 1.0 + 0.09 * np.exp(-t / 0.05)
    env *= 0.88 + 0.12 * np.exp(-t / 1.6)
    env *= 1.0 + 0.07 * np.sin(
        2.0 * math.pi * 0.27 * t + rng.uniform(0.0, 2.0 * math.pi))

    sig = (sig + bow + bow_attack) * env * amp
    sig = soft_clip(sig, 1.30)
    sig = peaking_eq(sig, 300.0, 1.1, 2.0)
    sig = peaking_eq(sig, 1100.0, 1.5, 2.8)
    sig = peaking_eq(sig, 3000.0, 1.2, 1.0)
    sig = peaking_eq(sig, 5000.0, 0.8, -3.5)
    sig = lowpass(sig, 6000.0, order=2)
    sig = highpass(sig, 85.0)
    return sig


def low_drone(freq: float, dur: float, amp: float = 0.08) -> np.ndarray:
    """低音持续音，给“空、远”的二胡曲垫底。"""
    n = max(1, int(dur * SR))
    t = np.arange(n) / SR
    sig = (np.sin(2.0 * math.pi * freq * t)
           + 0.42 * np.sin(2.0 * math.pi * 2.0 * freq * t)
           + 0.22 * np.sin(2.0 * math.pi * 3.0 * freq * t)
           + 0.25 * np.sin(2.0 * math.pi * 1.5 * freq * t))
    env = (1.0 - np.exp(-t / 1.3)) * np.clip((dur - t) / 1.6, 0.0, 1.0)
    return sig * env * amp


# ---------------------------------------------------------------------------
# 琵琶：Karplus-Strong 拨弦 + 轮指 + 扫弦
# ---------------------------------------------------------------------------

def pipa_pluck(freq: float, dur: float, amp: float = 1.0, *,
               damping: float = 0.995, seed: int = 0,
               bright: float = 0.75) -> np.ndarray:
    """一个琵琶单音。用延迟线反馈模拟弦的振动。"""
    n = max(1, int(dur * SR))
    rng = np.random.default_rng(seed)
    period = max(2, int(round(SR / max(freq, 40.0))))

    exc = np.zeros(n, dtype=np.float64)
    m = min(period, n)
    burst = rng.standard_normal(m)
    if m > 2:
        burst = signal.lfilter([0.65, 0.35], [1.0], burst)
    exc[:m] = burst

    g = float(np.clip(damping, 0.90, 0.9995))
    a = np.zeros(period + 2, dtype=np.float64)
    a[0] = 1.0
    a[period] = -0.5 * g
    a[period + 1] = -0.5 * g
    y = signal.lfilter([1.0], a, exc)

    peak = float(np.max(np.abs(y))) + 1e-12
    y /= peak

    tt = np.arange(n) / SR

    # 指甲/拨片触弦的亮声
    pick = rng.standard_normal(n)
    pick = highpass(pick, 1800.0)
    pick *= np.exp(-tt / 0.0035)
    y = y + 0.09 * bright * pick

    # 一点金属感的非谐波，增加“琵琶味”
    y += 0.03 * bright * np.sin(2.0 * math.pi * freq * 2.73 * tt) * np.exp(-tt / 0.05)

    # 琴腔共鸣
    y = peaking_eq(y, 310.0, 1.1, 2.2)
    y = peaking_eq(y, 1250.0, 1.3, 3.0)
    y = peaking_eq(y, 3300.0, 1.1, 1.0)
    y = lowpass(y, 7000.0)
    y = highpass(y, 95.0)

    a_n = max(1, int(0.002 * SR))
    env = np.ones(n, dtype=np.float64)
    env[:a_n] = np.linspace(0.0, 1.0, a_n)
    r_n = max(1, int(0.015 * SR))
    env[-r_n:] *= np.linspace(1.0, 0.0, r_n)
    return y * env * amp


def pipa_tremolo(freq: float, dur: float, *, rate: float = 12.0,
                 amp: float = 1.0, seed: int = 0) -> np.ndarray:
    """轮指：快速重复拨弦，带轻微力度和时值变化。"""
    n = max(1, int(dur * SR))
    out = np.zeros(n, dtype=np.float64)
    rng = np.random.default_rng(seed)
    t = 0.0
    i = 0
    while t < dur:
        d = min(0.18, dur - t + 0.08)
        note = pipa_pluck(freq, d,
                          amp=0.42 * (0.85 + 0.30 * rng.random()),
                          damping=0.995, seed=seed + i * 13)
        add(out, note, t)
        t += (1.0 / rate) * (0.96 + 0.08 * rng.random())
        i += 1

    tt = np.arange(n) / SR
    env = np.clip(tt / 0.12, 0.0, 1.0) * np.clip((dur - tt) / 0.18, 0.0, 1.0)
    env *= 0.90 + 0.10 * np.sin(math.pi * np.clip(tt / max(dur, 1e-6), 0.0, 1.0))
    return out * env * amp


def pipa_strum(freqs: list[float], dur: float = 1.2, *,
               amp: float = 1.0, spread: float = 0.018,
               seed: int = 0) -> np.ndarray:
    """扫弦：几个音错开极短时间，像手指扫过弦。"""
    n = max(1, int(dur * SR))
    out = np.zeros(n, dtype=np.float64)
    for i, freq in enumerate(freqs):
        start = i * spread
        note = pipa_pluck(freq, max(0.20, dur - start),
                          amp=0.52, damping=0.996, seed=seed + i * 29)
        add(out, note, start)

    rng = np.random.default_rng(seed + 101)
    brush = rng.standard_normal(n)
    brush = bandpass(brush, 1200.0, 4800.0)
    brush *= np.exp(-np.arange(n) / (0.045 * SR))
    out += 0.028 * brush

    r_n = min(n, max(1, int(0.03 * SR)))
    out[-r_n:] *= np.linspace(1.0, 0.0, r_n)
    return out * amp


def pipa_harmonic(freq: float, dur: float, amp: float = 1.0,
                  seed: int = 0) -> np.ndarray:
    """琵琶泛音：比实音更清、更亮，像夜里的一点月光。"""
    n = max(1, int(dur * SR))
    t = np.arange(n) / SR
    rng = np.random.default_rng(seed)

    sig = (np.sin(2.0 * math.pi * freq * t)
           + 0.26 * np.sin(2.0 * math.pi * 2.0 * freq * t)
           + 0.08 * np.sin(2.0 * math.pi * 3.0 * freq * t)
           + 0.16 * np.sin(2.0 * math.pi * 1.004 * freq * t + 0.7))

    env = (1.0 - np.exp(-t / 0.004)) * np.exp(-t / 0.95)
    noise = highpass(rng.standard_normal(n), 3500.0)
    noise *= np.exp(-t / 0.008) * 0.025

    out = (sig * env + noise) * amp
    r_n = min(n, max(1, int(0.05 * SR)))
    out[-r_n:] *= np.linspace(1.0, 0.0, r_n)
    return out


# ---------------------------------------------------------------------------
# 战鼓
# ---------------------------------------------------------------------------

def drum_hit(amp: float = 1.0, pitch: float = 80.0,
             dur: float = 0.9, seed: int = 0) -> np.ndarray:
    n = max(1, int(dur * SR))
    t = np.arange(n) / SR
    f = 38.0 + (float(pitch) - 38.0) * np.exp(-t * 9.0)
    phase = 2.0 * math.pi * np.cumsum(f) / SR

    body = np.sin(phase) * np.exp(-t * 6.5)
    body += 0.35 * np.sin(2.0 * phase) * np.exp(-t * 8.0)

    rng = np.random.default_rng(seed)
    noise = rng.standard_normal(n)
    noise = lowpass(noise, 380.0)
    noise *= np.exp(-t * 13.0) * 0.35

    click = highpass(rng.standard_normal(n), 1300.0)
    click *= np.exp(-t * 65.0) * 0.16

    sig = soft_clip(body + noise + click, 1.70)
    sig *= np.clip((dur - t) / 0.12, 0.0, 1.0)
    return sig * amp


# ---------------------------------------------------------------------------
# 四首小样
# ---------------------------------------------------------------------------

def track_quanyue() -> np.ndarray:
    """《泉月寒弦》琵琶 · 静 · 56 BPM。"""
    bpm = 56.0
    beat = 60.0 / bpm
    total = 15.0
    buf = np.zeros(int((total + 2.5) * SR), dtype=np.float64)

    # 很轻的低音，给独奏一点温度
    add(buf, low_drone(nf("D2"), total + 1.0, amp=0.030), 0.0)

    # 开场：D3 - A3 - D4 慢速琶音，像月光一点点铺开
    opening = [("D3", 0.58), ("A3", 0.50), ("D4", 0.44)]
    for i, (name, amp) in enumerate(opening):
        add(buf, pipa_pluck(nf(name), 2.6,
                            amp=amp, damping=0.997, bright=0.50,
                            seed=1100 + i * 9), i * 0.10)

    # 主旋律：D 羽调式（D F G A C），全部新写
    melody = [
        (2.0,  "F3", 1.0, 0.52),
        (3.0,  "G3", 1.0, 0.50),
        (4.0,  "A3", 2.0, 0.62),
        (6.0,  "C4", 1.0, 0.56),
        (7.0,  "D4", 2.0, 0.64),
        (9.0,  "F4", 1.0, 0.58),
        (10.0, "G4", 1.0, 0.55),
        (11.0, "A4", 1.5, 0.66),
        (12.5, "D4", 1.5, 0.58),
    ]
    for i, (pos, name, beats, amp) in enumerate(melody):
        add(buf, pipa_pluck(nf(name), beats * beat + 0.85,
                            amp=amp, damping=0.997, bright=0.50,
                            seed=1130 + i * 7), pos * beat)

    # 装饰音：轻轻带过，不抢主音
    grace = [
        (3.75, "G3", 0.34), (6.75, "C4", 0.34),
        (10.75, "G4", 0.34), (12.25, "A3", 0.30),
    ]
    for i, (pos, name, amp) in enumerate(grace):
        add(buf, pipa_pluck(nf(name), 0.8,
                            amp=amp, damping=0.997, bright=0.52,
                            seed=1180 + i * 3), pos * beat)

    # 高音泛音：像月光落在弦上
    add(buf, pipa_harmonic(nf("D5"), 3.2, amp=0.20, seed=1200), 11.5 * beat)
    add(buf, pipa_harmonic(nf("A5"), 3.0, amp=0.14, seed=1210), 11.8 * beat)

    # 低音收尾，把句子稳住
    add(buf, pipa_pluck(nf("D3"), 2.4,
                        amp=0.38, damping=0.997, bright=0.50,
                        seed=1220), 12.0 * beat)

    return finalize(buf, total, wet=0.32, decay=2.0, seed=51, tone=6500.0,
                    target_rms=0.15, comp_threshold=0.12,
                    comp_ratio=3.0, comp_attack=0.006,
                    comp_release=0.18, limit_ceiling=0.52)


def track_shuangtian() -> np.ndarray:
    """《霜天孤雁》琵琶 + 低音持续音 · 远 · 44 BPM。"""
    bpm = 44.0
    beat = 60.0 / bpm
    total = 15.0
    buf = np.zeros(int((total + 2.5) * SR), dtype=np.float64)

    # 低音铺底：A2 + E3，很轻，像远山里的空气
    add(buf, low_drone(nf("A2"), total + 1.0, amp=0.045), 0.0)
    add(buf, low_drone(nf("E3"), total + 1.0, amp=0.020), 0.0)

    # 开场：A2 - E3 - A3 慢速琶音
    opening = [("A2", 0.55), ("E3", 0.42), ("A3", 0.38)]
    for i, (name, amp) in enumerate(opening):
        add(buf, pipa_pluck(nf(name), 3.0,
                            amp=amp, damping=0.9975, bright=0.45,
                            seed=1300 + i * 11), i * 0.15)

    # 主旋律：A 羽调式，低音区、留白多
    melody = [
        (3.0, "C3", 1.0, 0.52),
        (4.0, "D3", 1.0, 0.54),
        (5.0, "E3", 2.0, 0.64),
        (7.0, "G3", 1.0, 0.55),
        (8.0, "E3", 0.5, 0.50),
        (8.5, "D3", 0.5, 0.50),
        (9.0, "A2", 1.5, 0.62),
    ]
    for i, (pos, name, beats, amp) in enumerate(melody):
        add(buf, pipa_pluck(nf(name), beats * beat + 0.90,
                            amp=amp, damping=0.9975, bright=0.45,
                            seed=1330 + i * 7), pos * beat)

    # 装饰音
    grace = [(4.75, "D3", 0.32), (8.75, "C3", 0.30)]
    for i, (pos, name, amp) in enumerate(grace):
        add(buf, pipa_pluck(nf(name), 0.9,
                            amp=amp, damping=0.9975, bright=0.47,
                            seed=1380 + i * 3), pos * beat)

    # 两个很轻的泛音，像远处孤雁的回声
    add(buf, pipa_harmonic(nf("A4"), 3.2, amp=0.16, seed=1400), 8.0 * beat)
    add(buf, pipa_harmonic(nf("E5"), 3.0, amp=0.11, seed=1410), 8.3 * beat)

    # 低音收尾
    add(buf, pipa_pluck(nf("A2"), 2.6,
                        amp=0.40, damping=0.9975, bright=0.45,
                        seed=1420), 9.0 * beat)

    return finalize(buf, total, wet=0.36, decay=1.9, seed=61, tone=6000.0,
                    target_rms=0.15, comp_threshold=0.12,
                    comp_ratio=3.0, comp_attack=0.006,
                    comp_release=0.18, limit_ceiling=0.52)


def track_tiema() -> np.ndarray:
    """《铁马金戈》琵琶 · 燃 · 108 BPM。"""
    bpm = 108.0
    beat = 60.0 / bpm
    total = 14.8
    buf = np.zeros(int((total + 2.5) * SR), dtype=np.float64)

    # 开场：低音区慢慢铺开
    intro = [
        (0.0, "A3", 1.0, 0.86, 0.996),
        (1.0, "C4", 0.5, 0.70, 0.996),
        (1.5, "D4", 0.5, 0.70, 0.996),
        (2.0, "E4", 0.5, 0.75, 0.996),
        (2.5, "A3", 0.5, 0.80, 0.996),
        (3.0, "A4", 1.0, 0.82, 0.996),
    ]
    for i, (pos, name, beats, amp, damping) in enumerate(intro):
        add(buf, pipa_pluck(nf(name), beats * beat + 0.55,
                            amp=amp, damping=damping, seed=400 + i * 7),
            pos * beat)

    # 第一段旋律：8 分音符，像马蹄由远及近
    melody = [
        (4.0, "A4", 0.75), (4.5, "G4", 0.70),
        (5.0, "E4", 0.70), (5.5, "D4", 0.70),
        (6.0, "C4", 0.72), (6.5, "D4", 0.70),
        (7.0, "E4", 0.72), (7.5, "G4", 0.75),
        (8.0, "A4", 0.82), (8.5, "C5", 0.82),
        (9.0, "A4", 0.80), (9.5, "G4", 0.76),
        (10.0, "E4", 0.76), (10.5, "D4", 0.72),
        (11.0, "C4", 0.72), (11.5, "A3", 0.76),
    ]
    for i, (pos, name, amp) in enumerate(melody):
        add(buf, pipa_pluck(nf(name), 0.5 * beat + 0.55,
                            amp=amp, damping=0.995, seed=450 + i * 5),
            pos * beat)

    # 轮指：由弱到强
    add(buf, pipa_tremolo(nf("A4"), 4.0 * beat,
                          rate=12.0, amp=0.86, seed=500), 12.0 * beat)

    # 扫弦：四小节，像列阵推进
    chords = [
        (16.0, ["A3", "C4", "E4"]),
        (17.0, ["G3", "C4", "D4"]),
        (18.0, ["A3", "C4", "E4"]),
        (19.0, ["G3", "C4", "D4"]),
    ]
    for j, (pos, chord) in enumerate(chords):
        add(buf, pipa_strum([nf(x) for x in chord],
                            dur=1.0 * beat + 0.90,
                            amp=0.80, seed=550 + j * 11),
            pos * beat)

    # 收尾：快速下行 + 最后一个大扫弦
    outro = [
        (20.0, "A4", 0.80), (20.25, "G4", 0.76),
        (20.5, "E4", 0.74), (20.75, "D4", 0.74),
        (21.0, "C4", 0.74), (21.25, "A3", 0.78),
        (22.0, "A4", 0.80), (22.25, "G4", 0.76),
        (22.5, "E4", 0.74), (22.75, "D4", 0.74),
        (23.0, "C4", 0.74), (23.25, "A3", 0.78),
    ]
    for i, (pos, name, amp) in enumerate(outro):
        add(buf, pipa_pluck(nf(name), 0.25 * beat + 0.55,
                            amp=amp, damping=0.995, seed=600 + i * 3),
            pos * beat)

    add(buf, pipa_strum([nf("A3"), nf("C4"), nf("E4"), nf("A4")],
                        dur=1.4 * beat + 0.95, amp=0.86, seed=660),
        24.0 * beat)

    return finalize(buf, total, wet=0.28, decay=2.5, seed=31, tone=6500.0,
                    target_rms=0.16, comp_threshold=0.20,
                    comp_ratio=2.5, comp_attack=0.008,
                    comp_release=0.15)


def track_fenglei() -> np.ndarray:
    """《风雷夜战》琵琶 + 战鼓 · 烈 · 104 BPM。"""
    bpm = 104.0
    beat = 60.0 / bpm
    total = 14.8
    buf = np.zeros(int((total + 2.5) * SR), dtype=np.float64)

    # 0~4 拍：战鼓开场，低音琵琶像远处的脚步
    intro_drums = [
        (0.0, 0.58, 72.0), (1.0, 0.68, 78.0),
        (2.0, 0.80, 84.0), (3.0, 0.96, 92.0),
        (3.5, 0.70, 100.0), (3.75, 0.54, 112.0),
    ]
    for i, (pos, amp, pitch) in enumerate(intro_drums):
        add(buf, drum_hit(amp=amp, pitch=pitch, seed=700 + i), pos * beat)

    add(buf, pipa_pluck(nf("A2"), 4.0 * beat + 0.9,
                        amp=0.34, damping=0.998, bright=0.40,
                        seed=710), 0.0)
    for i, pos in enumerate((0.0, 1.0, 2.0, 3.0)):
        add(buf, pipa_pluck(nf("A3"), 0.32,
                            amp=0.38, damping=0.985, seed=720 + i),
            pos * beat)

    # 4~8 拍：低音 ostinato，马蹄由远及近
    ost = ["A3", "E4"] * 4
    for i, name in enumerate(ost):
        add(buf, pipa_pluck(nf(name), 0.5 * beat + 0.45,
                            amp=0.54, damping=0.993, seed=740 + i * 3),
            (4.0 + i * 0.5) * beat)
    add(buf, pipa_harmonic(nf("A4"), 2.4, amp=0.10, seed=735), 4.0 * beat)

    for i, (pos, amp, pitch) in enumerate([
        (4.0, 0.54, 80.0), (6.0, 0.60, 86.0), (7.5, 0.70, 96.0),
    ]):
        add(buf, drum_hit(amp=amp, pitch=pitch, seed=760 + i), pos * beat)

    # 8~12 拍：去掉二胡，改成琵琶独奏的“静—紧—起”
    # 低音 A2 长音铺底，像战局里突然安静下来
    add(buf, pipa_pluck(nf("A2"), 4.0 * beat + 1.0,
                        amp=0.46, damping=0.998, bright=0.38,
                        seed=800), 8.0 * beat)

    solo = [
        (8.0,  "A3", 1.5, 0.58),
        (9.5,  "C4", 1.0, 0.54),
        (10.5, "D4", 0.5, 0.56),
        (11.0, "E4", 1.0, 0.60),
        (11.5, "G4", 0.5, 0.56),
        (11.75, "A4", 0.25, 0.58),
    ]
    for i, (pos, name, beats, amp) in enumerate(solo):
        add(buf, pipa_pluck(nf(name), beats * beat + 0.75,
                            amp=amp, damping=0.996, bright=0.50,
                            seed=810 + i * 7), pos * beat)

    # 轮指从低处慢慢起来，接 12 拍的爆发
    add(buf, pipa_tremolo(nf("A4"), 1.0 * beat,
                          rate=9.0, amp=0.50, seed=850), 10.0 * beat)

    # 很轻的泛音，给“夜战”留一点月光
    add(buf, pipa_harmonic(nf("A4"), 2.5, amp=0.14, seed=860), 8.5 * beat)
    add(buf, pipa_harmonic(nf("E5"), 2.5, amp=0.12, seed=870), 9.5 * beat)
    add(buf, pipa_harmonic(nf("A5"), 2.0, amp=0.09, seed=880), 11.0 * beat)

    # 8 拍先落一记轻鼓，然后 11~12 拍鼓点渐紧
    add(buf, drum_hit(amp=0.35, pitch=70.0, seed=890), 8.0 * beat)
    for i, (pos, amp, pitch) in enumerate([
        (11.0, 0.45, 82.0), (11.25, 0.55, 88.0),
        (11.5, 0.65, 94.0), (11.75, 0.75, 100.0),
    ]):
        add(buf, drum_hit(amp=amp, pitch=pitch, seed=900 + i), pos * beat)

    # 12~16 拍：轮指上行 + 战鼓回来
    add(buf, pipa_tremolo(nf("A4"), 2.0 * beat,
                          rate=12.5, amp=0.86, seed=920), 12.0 * beat)
    add(buf, pipa_tremolo(nf("C5"), 1.0 * beat,
                          rate=12.5, amp=0.78, seed=930), 14.0 * beat)
    add(buf, pipa_tremolo(nf("E5"), 1.0 * beat,
                          rate=12.5, amp=0.72, seed=940), 15.0 * beat)
    add(buf, pipa_pluck(nf("A3"), 2.0 * beat,
                        amp=0.38, damping=0.996, bright=0.50,
                        seed=950), 12.0 * beat)

    for i, (pos, amp, pitch) in enumerate([
        (12.0, 0.84, 88.0), (13.0, 0.76, 92.0),
        (14.0, 0.82, 96.0), (15.0, 0.86, 100.0),
        (15.5, 0.90, 104.0),
    ]):
        add(buf, drum_hit(amp=amp, pitch=pitch, seed=960 + i), pos * beat)

    # 16~20 拍：扫弦推进
    chords = [
        (16.0, ["A3", "C4", "E4"]),
        (17.0, ["G3", "C4", "D4"]),
        (18.0, ["A3", "C4", "E4"]),
        (19.0, ["G3", "C4", "D4"]),
    ]
    for j, (pos, chord) in enumerate(chords):
        add(buf, pipa_strum([nf(x) for x in chord],
                            dur=1.0 * beat + 0.80,
                            amp=0.82, seed=1000 + j * 13),
            pos * beat)
        add(buf, drum_hit(amp=0.72, pitch=88.0 + j * 6,
                          seed=1040 + j), pos * beat)

    # 20~24 拍：冲刺、鼓花、最后重音
    climax = [
        (20.0, "A4", 0.84), (20.25, "G4", 0.80),
        (20.5, "E4", 0.78), (20.75, "D4", 0.78),
        (21.0, "C4", 0.78), (21.25, "A3", 0.80),
        (21.5, "E4", 0.78), (21.75, "D4", 0.76),
    ]
    for i, (pos, name, amp) in enumerate(climax):
        add(buf, pipa_pluck(nf(name), 0.25 * beat + 0.50,
                            amp=amp, damping=0.995, seed=1080 + i * 3),
            pos * beat)

    add(buf, pipa_strum([nf("A3"), nf("C4"), nf("E4"), nf("A4")],
                        dur=1.0 * beat + 0.90, amp=0.90, seed=1120),
        22.0 * beat)
    add(buf, pipa_strum([nf("G3"), nf("C4"), nf("D4"), nf("G4")],
                        dur=1.0 * beat + 0.90, amp=0.86, seed=1130),
        23.0 * beat)

    for i, pos in enumerate((22.0, 22.5, 23.0, 23.5, 23.75)):
        add(buf, drum_hit(amp=0.72 + 0.04 * i, pitch=92.0 + i * 4,
                          seed=1160 + i), pos * beat)

    # 最后一下：低音、扫弦、鼓一起收住
    add(buf, pipa_pluck(nf("A2"), 2.0 * beat,
                        amp=0.36, damping=0.998, bright=0.40,
                        seed=1200), 24.0 * beat)
    add(buf, pipa_strum([nf("A3"), nf("C4"), nf("E4"), nf("A4")],
                        dur=1.2 * beat + 0.95, amp=0.95, seed=1210),
        24.0 * beat)
    add(buf, drum_hit(amp=0.88, pitch=70.0, seed=1220), 24.0 * beat)

    return finalize(buf, total, wet=0.24, decay=2.6, seed=41, tone=6200.0,
                    target_rms=0.16, comp_threshold=0.22,
                    comp_ratio=2.2, comp_attack=0.008,
                    comp_release=0.18)


# ---------------------------------------------------------------------------
# 输出 + 试听统计
# ---------------------------------------------------------------------------

TRACKS = [
    ("01-quanyue-hanxian.wav", "泉月寒弦", "琵琶 · 静 · 56 BPM", track_quanyue),
    ("02-shuangtian-guyan.wav", "霜天孤雁", "琵琶 + 低音 · 远 · 44 BPM", track_shuangtian),
    ("03-tiema-jinge.wav", "铁马金戈", "琵琶 · 燃 · 108 BPM", track_tiema),
    ("04-fenglei-yezhan.wav", "风雷夜战", "琵琶 + 战鼓 · 烈 · 104 BPM", track_fenglei),
]


def main() -> None:
    os.makedirs(OUT_DIR, exist_ok=True)
    for filename, title, desc, fn in TRACKS:
        print("rendering", title, "...")
        stereo = fn()
        stereo = np.clip(stereo, -1.0, 1.0)
        data = (stereo * 32767.0).astype(np.int16)
        path = os.path.join(OUT_DIR, filename)
        wavfile.write(path, SR, data)

        peak = float(np.max(np.abs(stereo)))
        rms = float(np.sqrt(np.mean(stereo ** 2)))
        print("  ->", path)
        print("     duration=%.2fs peak=%.3f rms=%.4f size=%.2fMB"
              % (len(stereo) / SR, peak, rms,
                 os.path.getsize(path) / (1024.0 * 1024.0)))


if __name__ == "__main__":
    main()

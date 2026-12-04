#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
原创古风背景音乐 · 完整循环版

四首均已由用户试听确认（第 3、4 首为琵琶燃曲，第 1、2 首为慢速琵琶）。
本脚本把 12~15 秒小样扩展成 24~28 秒、可无缝循环的正式曲目：

- 01 泉月寒弦  56 BPM · 24 拍 · 25.71 秒
- 02 霜天孤雁  44 BPM · 20 拍 · 27.27 秒
- 03 铁马金戈 108 BPM · 48 拍 · 26.67 秒
- 04 风雷夜战 104 BPM · 48 拍 · 27.69 秒

无缝循环的做法：多渲染 5 秒尾音，再把超出循环点的部分叠回开头，
所以混响和长音在循环点不会断。全部旋律原创，不使用第三方录音/采样。
"""

from __future__ import annotations

import math
import os
import sys

import numpy as np
from scipy import signal
from scipy.io import wavfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import make_music_v2 as mm  # noqa: E402

SR = mm.SR
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, "music")

TAIL_SEC = 5.0


# ---------------------------------------------------------------------------
# 循环母带
# ---------------------------------------------------------------------------

def master_loop(stereo: np.ndarray, *, seconds: float = 2.0,
                **kwargs) -> np.ndarray:
    """循环母带：前后各补一段，让压缩器和限幅器的状态跨过循环点。"""
    pre = min(len(stereo), max(1, int(seconds * SR)))
    if len(stereo) <= pre:
        return mm.master_stereo(stereo, **kwargs)
    ext = np.concatenate([stereo[-pre:], stereo, stereo[:pre]], axis=0)
    out = mm.master_stereo(ext, **kwargs)
    return out[pre:pre + len(stereo)]


def loop_finalize(mono: np.ndarray, total_sec: float, *,
                  wet: float = 0.30, decay: float = 2.2,
                  seed: int = 1, tone: float = 6200.0,
                  target_rms: float = 0.16,
                  comp_threshold: float = 0.20,
                  comp_ratio: float = 2.8,
                  comp_attack: float = 0.006,
                  comp_release: float = 0.16,
                  limit_ceiling: float = 0.78) -> np.ndarray:
    """加混响，并把尾音折回开头，得到真正无缝的循环。"""
    n_loop = int(round(total_sec * SR))
    n_total = n_loop + int(TAIL_SEC * SR)

    if len(mono) < n_total:
        mono = np.pad(mono, (0, n_total - len(mono)))
    else:
        mono = mono[:n_total]

    mono = mm.highpass(mono, 35.0)

    ir_l = mm.make_ir(3.4, decay, seed=seed, tone=tone)
    ir_r = mm.make_ir(3.4, decay, seed=seed + 1, tone=tone)
    wet_l = signal.fftconvolve(mono, ir_l)[:n_total]
    wet_r = signal.fftconvolve(mono, ir_r)[:n_total]

    out_l = mono + wet_l * wet
    out_r = mono + wet_r * wet

    # 把循环点之后的尾音叠回开头
    tail_n = n_total - n_loop
    out_l[:tail_n] += out_l[n_loop:n_total]
    out_r[:tail_n] += out_r[n_loop:n_total]
    out_l = out_l[:n_loop]
    out_r = out_r[:n_loop]

    stereo = master_loop(
        np.stack([out_l, out_r], axis=1),
        target_rms=target_rms,
        threshold=comp_threshold,
        ratio=comp_ratio,
        attack=comp_attack,
        release=comp_release,
        limit_ceiling=limit_ceiling,
    )
    return np.clip(stereo, -0.999, 0.999)


def new_buf(total_sec: float) -> np.ndarray:
    return np.zeros(int((total_sec + TAIL_SEC) * SR), dtype=np.float64)


def pluck(buf: np.ndarray, beat: float, pos: float, name: str,
          length: float, amp: float, *, seed: int,
          damping: float = 0.996, bright: float = 0.50,
          extra: float = 0.90) -> None:
    dur = length * beat + extra
    mm.add(buf, mm.pipa_pluck(mm.nf(name), dur, amp=amp,
                              damping=damping, bright=bright, seed=seed),
           pos * beat)


def tremolo(buf: np.ndarray, beat: float, pos: float, name: str,
            length: float, amp: float, *, rate: float, seed: int) -> None:
    mm.add(buf, mm.pipa_tremolo(mm.nf(name), length * beat,
                                rate=rate, amp=amp, seed=seed),
           pos * beat)


def harmonic(buf: np.ndarray, beat: float, pos: float, name: str,
             dur: float, amp: float, *, seed: int) -> None:
    mm.add(buf, mm.pipa_harmonic(mm.nf(name), dur, amp=amp, seed=seed),
           pos * beat)


def strum(buf: np.ndarray, beat: float, pos: float, names: list[str],
          length: float, amp: float, *, seed: int) -> None:
    mm.add(buf, mm.pipa_strum([mm.nf(x) for x in names],
                              dur=length * beat + 0.85,
                              amp=amp, seed=seed),
           pos * beat)


def drum(buf: np.ndarray, beat: float, pos: float, amp: float,
         pitch: float, *, seed: int) -> None:
    mm.add(buf, mm.drum_hit(amp=amp, pitch=pitch, seed=seed), pos * beat)


# ---------------------------------------------------------------------------
# 01 泉月寒弦 · 56 BPM · 24 拍 · 25.71 秒
# ---------------------------------------------------------------------------

def track_quanyue() -> np.ndarray:
    bpm = 56.0
    beat = 60.0 / bpm
    total = 24.0 * beat
    buf = new_buf(total)

    # 很轻的低音铺底
    mm.add(buf, mm.low_drone(mm.nf("D2"), total + 1.0, amp=0.028), 0.0)

    # 开场：D3 - A3 - D4 慢速琶音
    for i, (name, amp) in enumerate((("D3", 0.56), ("A3", 0.48), ("D4", 0.42))):
        pluck(buf, beat, i * 0.10, name, 2.8, amp,
              seed=2100 + i * 9, damping=0.997, bright=0.50)

    # A 段旋律
    melody_a = [
        (2.0,  "F3", 1.0, 0.52),
        (3.0,  "G3", 1.0, 0.50),
        (4.0,  "A3", 2.0, 0.62),
        (6.0,  "C4", 1.0, 0.56),
        (7.0,  "D4", 2.0, 0.64),
        (9.0,  "F4", 1.0, 0.58),
        (10.0, "G4", 1.0, 0.55),
        (11.0, "A4", 1.5, 0.66),
        (12.5, "G4", 0.5, 0.52),
        (13.0, "F4", 1.0, 0.56),
        (14.0, "D4", 2.0, 0.60),
    ]
    for i, (pos, name, length, amp) in enumerate(melody_a):
        pluck(buf, beat, pos, name, length, amp,
              seed=2130 + i * 7, damping=0.997, bright=0.50,
              extra=1.10 if length >= 2.0 else 0.90)

    # B 段：高八度回声，留白更多
    melody_b = [
        (16.0, "D5", 1.0, 0.66),
        (17.0, "C5", 1.0, 0.62),
        (18.0, "A4", 2.0, 0.68),
        (20.0, "G4", 1.0, 0.56),
        (21.0, "F4", 1.0, 0.54),
        (22.0, "D4", 1.0, 0.58),
        (23.0, "D3", 1.0, 0.48),
    ]
    for i, (pos, name, length, amp) in enumerate(melody_b):
        pluck(buf, beat, pos, name, length, amp,
              seed=2170 + i * 7, damping=0.997, bright=0.52,
              extra=1.15 if length >= 2.0 else 0.90)

    # 装饰音
    for i, (pos, name, amp) in enumerate((
        (3.75, "G3", 0.32), (6.75, "C4", 0.34),
        (10.75, "G4", 0.34), (12.25, "A3", 0.30),
        (17.75, "D5", 0.28), (19.75, "C5", 0.28),
        (21.75, "A3", 0.28),
    )):
        pluck(buf, beat, pos, name, 0.65, amp,
              seed=2210 + i * 5, damping=0.997, bright=0.52, extra=0.55)

    # 低音与泛音
    for i, pos in enumerate((0.0, 8.0, 16.0, 20.0)):
        pluck(buf, beat, pos, "D3", 2.4, 0.34,
              seed=2240 + i * 3, damping=0.997, bright=0.46, extra=1.40)
    for i, (pos, name, amp) in enumerate(((14.5, "A3", 0.30),
                                           (15.0, "D3", 0.30),
                                           (17.0, "A3", 0.28),
                                           (18.0, "D3", 0.32))):
        pluck(buf, beat, pos, name, 2.0, amp,
              seed=2250 + i * 3, damping=0.997, bright=0.46, extra=1.10)
    for i, (pos, name, dur, amp) in enumerate((
        (11.5, "D5", 3.0, 0.17),
        (14.5, "A5", 2.8, 0.11),
        (18.5, "D5", 3.0, 0.13),
        (23.5, "A5", 2.0, 0.08),
    )):
        harmonic(buf, beat, pos, name, dur, amp, seed=2270 + i * 3)

    return loop_finalize(buf, total, wet=0.32, decay=2.1, seed=51,
                         tone=6500.0, target_rms=0.15,
                         comp_threshold=0.12, comp_ratio=3.0,
                         comp_attack=0.006, comp_release=0.18,
                         limit_ceiling=0.60)


# ---------------------------------------------------------------------------
# 02 霜天孤雁 · 44 BPM · 20 拍 · 27.27 秒
# ---------------------------------------------------------------------------

def track_shuangtian() -> np.ndarray:
    bpm = 44.0
    beat = 60.0 / bpm
    total = 20.0 * beat
    buf = new_buf(total)

    # 低音铺底：A2 + E3
    mm.add(buf, mm.low_drone(mm.nf("A2"), total + 1.0, amp=0.042), 0.0)
    mm.add(buf, mm.low_drone(mm.nf("E3"), total + 1.0, amp=0.018), 0.0)

    # 开场：A2 - E3 - A3 慢速琶音
    for i, (name, amp) in enumerate((("A2", 0.55), ("E3", 0.42), ("A3", 0.38))):
        pluck(buf, beat, i * 0.15, name, 3.0, amp,
              seed=2300 + i * 11, damping=0.9975, bright=0.45)

    melody_a = [
        (3.0,  "C3", 1.0, 0.52),
        (4.0,  "D3", 1.0, 0.54),
        (5.0,  "E3", 2.0, 0.62),
        (7.0,  "G3", 1.0, 0.55),
        (8.0,  "E3", 1.0, 0.52),
        (9.0,  "D3", 1.0, 0.52),
        (10.0, "A2", 1.5, 0.60),
    ]
    # 开场琶音消散时，留一个很轻的中音，把空隙托住
    pluck(buf, beat, 2.0, "E3", 1.5, 0.32,
          seed=2325, damping=0.9975, bright=0.44, extra=1.00)
    for i, (pos, name, length, amp) in enumerate(melody_a):
        pluck(buf, beat, pos, name, length, amp,
              seed=2330 + i * 7, damping=0.9975, bright=0.45,
              extra=1.15 if length >= 2.0 else 0.95)

    melody_b = [
        (11.5, "C3", 0.5, 0.44),
        (12.0, "D3", 1.0, 0.52),
        (13.0, "E3", 1.0, 0.56),
        (14.0, "G3", 2.0, 0.62),
        (16.0, "E3", 1.0, 0.54),
        (17.0, "D3", 1.0, 0.52),
        (18.0, "A2", 2.0, 0.60),
    ]
    for i, (pos, name, length, amp) in enumerate(melody_b):
        pluck(buf, beat, pos, name, length, amp,
              seed=2370 + i * 7, damping=0.9975, bright=0.45,
              extra=1.15 if length >= 2.0 else 0.90)

    # 装饰音
    for i, (pos, name, amp) in enumerate((
        (4.75, "D3", 0.30), (7.75, "G3", 0.28),
        (12.75, "D3", 0.28), (16.75, "E3", 0.28),
    )):
        pluck(buf, beat, pos, name, 0.60, amp,
              seed=2400 + i * 5, damping=0.9975, bright=0.47, extra=0.55)

    # 低音与泛音
    for i, pos in enumerate((0.0, 10.0, 18.0)):
        pluck(buf, beat, pos, "A2", 2.6, 0.38,
              seed=2420 + i * 3, damping=0.9975, bright=0.42, extra=1.40)
    for i, (pos, name, dur, amp) in enumerate((
        (9.5, "A4", 3.0, 0.14),
        (14.5, "E5", 2.8, 0.11),
        (17.5, "A4", 2.6, 0.10),
        (19.5, "A5", 2.0, 0.07),
    )):
        harmonic(buf, beat, pos, name, dur, amp, seed=2440 + i * 3)

    return loop_finalize(buf, total, wet=0.34, decay=2.0, seed=61,
                         tone=6000.0, target_rms=0.15,
                         comp_threshold=0.12, comp_ratio=3.0,
                         comp_attack=0.006, comp_release=0.18,
                         limit_ceiling=0.60)


# ---------------------------------------------------------------------------
# 03 铁马金戈 · 108 BPM · 48 拍 · 26.67 秒
# ---------------------------------------------------------------------------

def track_tiema() -> np.ndarray:
    bpm = 108.0
    beat = 60.0 / bpm
    total = 48.0 * beat
    buf = new_buf(total)

    # 0~4 拍：低音区慢慢铺开（沿用已认可的开场）
    intro = [
        (0.0, "A3", 1.0, 0.86, 0.996),
        (1.0, "C4", 0.5, 0.70, 0.996),
        (1.5, "D4", 0.5, 0.70, 0.996),
        (2.0, "E4", 0.5, 0.75, 0.996),
        (2.5, "A3", 0.5, 0.80, 0.996),
        (3.0, "A4", 1.0, 0.82, 0.996),
    ]
    for i, (pos, name, length, amp, damping) in enumerate(intro):
        pluck(buf, beat, pos, name, length, amp,
              seed=2500 + i * 7, damping=damping, bright=0.60, extra=0.55)

    # 4~12 拍：第一段旋律
    melody_a = [
        (4.0, "A4", 0.75), (4.5, "G4", 0.70),
        (5.0, "E4", 0.70), (5.5, "D4", 0.70),
        (6.0, "C4", 0.72), (6.5, "D4", 0.70),
        (7.0, "E4", 0.72), (7.5, "G4", 0.75),
        (8.0, "A4", 0.82), (8.5, "C5", 0.82),
        (9.0, "A4", 0.80), (9.5, "G4", 0.76),
        (10.0, "E4", 0.76), (10.5, "D4", 0.72),
        (11.0, "C4", 0.72), (11.5, "A3", 0.76),
    ]
    for i, (pos, name, amp) in enumerate(melody_a):
        pluck(buf, beat, pos, name, 0.5, amp,
              seed=2530 + i * 5, damping=0.995, bright=0.60, extra=0.55)

    # 12~16 拍：轮指
    tremolo(buf, beat, 12.0, "A4", 4.0, 0.84, rate=12.0, seed=2570)

    # 16~20 拍：扫弦推进
    for j, (pos, chord) in enumerate((
        (16.0, ["A3", "C4", "E4"]),
        (17.0, ["G3", "C4", "D4"]),
        (18.0, ["A3", "C4", "E4"]),
        (19.0, ["G3", "C4", "D4"]),
    )):
        strum(buf, beat, pos, chord, 1.0, 0.80, seed=2580 + j * 11)

    # 20~24 拍：下行冲刺（新写，不用原曲）
    run_a = [
        (20.0, "A4"), (20.25, "G4"), (20.5, "E4"), (20.75, "D4"),
        (21.0, "C4"), (21.25, "A3"), (22.0, "A4"), (22.25, "G4"),
        (22.5, "E4"), (22.75, "D4"), (23.0, "C4"), (23.25, "A3"),
    ]
    for i, (pos, name) in enumerate(run_a):
        pluck(buf, beat, pos, name, 0.25, 0.76,
              seed=2600 + i * 3, damping=0.995, bright=0.62, extra=0.50)
    strum(buf, beat, 24.0, ["A3", "C4", "E4"], 1.0, 0.72, seed=2630)

    # 24~32 拍：B 段，高音区推进
    for i, pos in enumerate((24.0, 24.5, 25.0, 25.5, 26.0, 26.5,
                             27.0, 27.5, 28.0, 28.5, 29.0, 29.5,
                             30.0, 30.5, 31.0, 31.5)):
        name = ("A3", "E4")[i % 2]
        pluck(buf, beat, pos, name, 0.32, 0.34,
              seed=2650 + i * 3, damping=0.993, bright=0.55, extra=0.35)

    melody_b = [
        (24.0, "A4", 0.78), (24.5, "C5", 0.78),
        (25.0, "D5", 0.82), (25.5, "E5", 0.84),
        (26.0, "D5", 0.80), (26.5, "C5", 0.78),
        (27.0, "A4", 0.78), (27.5, "G4", 0.74),
        (28.0, "A4", 0.80), (28.5, "C5", 0.82),
        (29.0, "E5", 0.84), (29.5, "D5", 0.80),
        (30.0, "C5", 0.78), (30.5, "A4", 0.76),
        (31.0, "G4", 0.74), (31.5, "E4", 0.74),
    ]
    for i, (pos, name, amp) in enumerate(melody_b):
        pluck(buf, beat, pos, name, 0.5, amp,
              seed=2690 + i * 5, damping=0.995, bright=0.62, extra=0.55)

    for i, pos in enumerate((24.0, 28.0)):
        pluck(buf, beat, pos, "A2", 3.4, 0.34,
              seed=2720 + i, damping=0.998, bright=0.40, extra=1.30)

    # 32~36 拍：轮指上行（低八度托底，避免高音轮指变薄）
    tremolo(buf, beat, 32.0, "A4", 2.0, 0.96, rate=13.0, seed=2730)
    tremolo(buf, beat, 34.0, "E5", 2.0, 1.00, rate=13.0, seed=2740)
    tremolo(buf, beat, 34.0, "A4", 2.0, 0.66, rate=13.0, seed=2742)
    strum(buf, beat, 32.0, ["A3", "C4", "E4"], 0.8, 0.55, seed=2745)
    strum(buf, beat, 34.0, ["A3", "C4", "E4"], 0.8, 0.50, seed=2747)
    pluck(buf, beat, 34.0, "A2", 2.0, 0.30,
          seed=2749, damping=0.998, bright=0.40, extra=0.80)
    for i, pos in enumerate((32.0, 34.0)):
        pluck(buf, beat, pos, "A3", 2.0, 0.40,
              seed=2750 + i, damping=0.996, bright=0.50, extra=0.60)

    # 36~40 拍：扫弦
    for j, (pos, chord) in enumerate((
        (36.0, ["A3", "C4", "E4"]),
        (37.0, ["G3", "C4", "D4"]),
        (38.0, ["A3", "C4", "E4"]),
        (39.0, ["G3", "C4", "D4"]),
    )):
        strum(buf, beat, pos, chord, 1.0, 0.84, seed=2770 + j * 13)

    # 40~44 拍：最高潮的快速下行
    run_b = [
        (40.0, "A5"), (40.25, "G5"), (40.5, "E5"), (40.75, "D5"),
        (41.0, "C5"), (41.25, "A4"), (41.5, "E5"), (41.75, "D5"),
        (42.0, "A4"), (42.25, "G4"), (42.5, "E4"), (42.75, "D4"),
        (43.0, "C4"), (43.25, "A3"), (43.5, "E4"), (43.75, "D4"),
    ]
    for i, (pos, name) in enumerate(run_b):
        pluck(buf, beat, pos, name, 0.25, 0.80,
              seed=2810 + i * 3, damping=0.995, bright=0.64, extra=0.50)

    # 44~48 拍：收束，尾音折回开头
    strum(buf, beat, 44.0, ["A3", "C4", "E4", "A4"], 2.2, 0.92, seed=2850)
    for i, (pos, name) in enumerate((
        (45.0, "A5"), (45.25, "G5"), (45.5, "E5"), (45.75, "D5"),
        (46.0, "C5"), (46.25, "A4"),
    )):
        pluck(buf, beat, pos, name, 0.25, 0.78,
              seed=2860 + i * 3, damping=0.995, bright=0.62, extra=0.55)
    pluck(buf, beat, 46.0, "A2", 3.8, 0.44,
          seed=2890, damping=0.998, bright=0.40, extra=1.30)
    harmonic(buf, beat, 47.0, "A5", 2.4, 0.14, seed=2895)

    return loop_finalize(buf, total, wet=0.28, decay=2.5, seed=71,
                         tone=6500.0, target_rms=0.16,
                         comp_threshold=0.20, comp_ratio=2.5,
                         comp_attack=0.008, comp_release=0.15,
                         limit_ceiling=0.82)


# ---------------------------------------------------------------------------
# 04 风雷夜战 · 104 BPM · 48 拍 · 27.69 秒
# ---------------------------------------------------------------------------

def track_fenglei() -> np.ndarray:
    bpm = 104.0
    beat = 60.0 / bpm
    total = 48.0 * beat
    buf = new_buf(total)

    # 0~4 拍：战鼓开场
    for i, (pos, amp, pitch) in enumerate((
        (0.0, 0.58, 72.0), (1.0, 0.68, 78.0),
        (2.0, 0.80, 84.0), (3.0, 0.96, 92.0),
        (3.5, 0.70, 100.0), (3.75, 0.54, 112.0),
    )):
        drum(buf, beat, pos, amp, pitch, seed=3000 + i)

    pluck(buf, beat, 0.0, "A2", 4.0, 0.34,
          seed=3010, damping=0.998, bright=0.40, extra=0.90)
    for i, pos in enumerate((0.0, 1.0, 2.0, 3.0)):
        pluck(buf, beat, pos, "A3", 0.32, 0.38,
              seed=3020 + i, damping=0.985, bright=0.55, extra=0.30)

    # 4~8 拍：低音 ostinato，马蹄由远及近
    for i, name in enumerate(("A3", "E4") * 4):
        pluck(buf, beat, 4.0 + i * 0.5, name, 0.5, 0.54,
              seed=3040 + i * 3, damping=0.993, bright=0.55, extra=0.45)
    harmonic(buf, beat, 4.0, "A4", 2.4, 0.10, seed=3045)

    for i, (pos, amp, pitch) in enumerate((
        (4.0, 0.54, 80.0), (6.0, 0.60, 86.0), (7.5, 0.70, 96.0),
    )):
        drum(buf, beat, pos, amp, pitch, seed=3050 + i)

    # 8~12 拍：琵琶独奏的“静—紧—起”
    pluck(buf, beat, 8.0, "A2", 4.0, 0.46,
          seed=3060, damping=0.998, bright=0.38, extra=1.00)
    solo = [
        (8.0, "A3", 1.5, 0.58),
        (9.5, "C4", 1.0, 0.54),
        (10.5, "D4", 0.5, 0.56),
        (11.0, "E4", 1.0, 0.60),
        (11.5, "G4", 0.5, 0.56),
        (11.75, "A4", 0.25, 0.58),
    ]
    for i, (pos, name, length, amp) in enumerate(solo):
        pluck(buf, beat, pos, name, length, amp,
              seed=3070 + i * 7, damping=0.996, bright=0.50,
              extra=0.75 if length >= 1.0 else 0.55)

    tremolo(buf, beat, 10.0, "A4", 1.0, 0.50, rate=9.0, seed=3090)
    for i, (pos, name, dur, amp) in enumerate((
        (8.5, "A4", 2.5, 0.14),
        (9.5, "E5", 2.5, 0.12),
        (11.0, "A5", 2.0, 0.09),
    )):
        harmonic(buf, beat, pos, name, dur, amp, seed=3095 + i * 3)

    drum(buf, beat, 8.0, 0.35, 70.0, seed=3100)
    for i, (pos, amp, pitch) in enumerate((
        (11.0, 0.45, 82.0), (11.25, 0.55, 88.0),
        (11.5, 0.65, 94.0), (11.75, 0.75, 100.0),
    )):
        drum(buf, beat, pos, amp, pitch, seed=3110 + i)

    # 12~16 拍：轮指上行 + 战鼓回来
    tremolo(buf, beat, 12.0, "A4", 2.0, 0.86, rate=12.5, seed=3120)
    tremolo(buf, beat, 14.0, "C5", 1.0, 0.78, rate=12.5, seed=3130)
    tremolo(buf, beat, 15.0, "E5", 1.0, 0.72, rate=12.5, seed=3140)
    pluck(buf, beat, 12.0, "A3", 2.0, 0.38,
          seed=3150, damping=0.996, bright=0.50, extra=0.60)
    for i, (pos, amp, pitch) in enumerate((
        (12.0, 0.84, 88.0), (13.0, 0.76, 92.0),
        (14.0, 0.82, 96.0), (15.0, 0.86, 100.0),
        (15.5, 0.90, 104.0),
    )):
        drum(buf, beat, pos, amp, pitch, seed=3160 + i)

    # 16~20 拍：扫弦推进
    for j, (pos, chord) in enumerate((
        (16.0, ["A3", "C4", "E4"]),
        (17.0, ["G3", "C4", "D4"]),
        (18.0, ["A3", "C4", "E4"]),
        (19.0, ["G3", "C4", "D4"]),
    )):
        strum(buf, beat, pos, chord, 1.0, 0.82, seed=3180 + j * 13)
        drum(buf, beat, pos, 0.72, 88.0 + j * 6, seed=3200 + j)

    # 20~24 拍：冲刺、鼓花、第一轮重音
    climax_a = [
        (20.0, "A4", 0.84), (20.25, "G4", 0.80),
        (20.5, "E4", 0.78), (20.75, "D4", 0.78),
        (21.0, "C4", 0.78), (21.25, "A3", 0.80),
        (21.5, "E4", 0.78), (21.75, "D4", 0.76),
    ]
    for i, (pos, name, amp) in enumerate(climax_a):
        pluck(buf, beat, pos, name, 0.25, amp,
              seed=3220 + i * 3, damping=0.995, bright=0.62, extra=0.50)

    strum(buf, beat, 22.0, ["A3", "C4", "E4", "A4"], 1.0, 0.90, seed=3250)
    strum(buf, beat, 23.0, ["G3", "C4", "D4", "G4"], 1.0, 0.86, seed=3260)
    for i, pos in enumerate((22.0, 22.5, 23.0, 23.5, 23.75)):
        drum(buf, beat, pos, 0.72 + 0.04 * i, 92.0 + i * 4, seed=3270 + i)
    strum(buf, beat, 24.0, ["A3", "C4", "E4", "A4"], 1.2, 0.95, seed=3280)
    drum(buf, beat, 24.0, 0.88, 70.0, seed=3285)

    # 24~28 拍：大战后的短暂安静
    pluck(buf, beat, 24.0, "A2", 3.8, 0.48,
          seed=3300, damping=0.998, bright=0.38, extra=1.10)
    aftermath = [
        (24.0, "A3", 1.2, 0.55),
        (25.0, "C4", 0.8, 0.52),
        (26.0, "D4", 0.5, 0.54),
        (26.5, "E4", 0.5, 0.58),
        (27.0, "G4", 0.5, 0.54),
        (27.5, "A4", 0.5, 0.56),
    ]
    for i, (pos, name, length, amp) in enumerate(aftermath):
        pluck(buf, beat, pos, name, length, amp,
              seed=3310 + i * 7, damping=0.996, bright=0.50, extra=0.65)
    for i, (pos, name, dur, amp) in enumerate((
        (24.5, "A4", 2.4, 0.12),
        (26.5, "E5", 2.4, 0.10),
    )):
        harmonic(buf, beat, pos, name, dur, amp, seed=3320 + i * 3)
    for i, pos in enumerate((26.0, 27.5)):
        drum(buf, beat, pos, 0.30, 68.0, seed=3330 + i)

    # 28~32 拍：第二次蓄力
    for i, name in enumerate(("A3", "E4") * 8):
        pluck(buf, beat, 28.0 + i * 0.5, name, 0.42, 0.46 + 0.02 * (i // 4),
              seed=3340 + i * 3, damping=0.993, bright=0.55, extra=0.40)
    for i, (pos, amp, pitch) in enumerate((
        (28.0, 0.50, 76.0), (29.0, 0.58, 82.0),
        (30.0, 0.66, 88.0), (31.0, 0.74, 94.0),
        (31.5, 0.82, 100.0), (31.75, 0.88, 108.0),
    )):
        drum(buf, beat, pos, amp, pitch, seed=3360 + i)
    tremolo(buf, beat, 30.0, "A4", 1.0, 0.55, rate=10.0, seed=3380)
    tremolo(buf, beat, 31.0, "C5", 1.0, 0.62, rate=11.0, seed=3385)

    # 32~36 拍：爆发
    tremolo(buf, beat, 32.0, "C5", 2.0, 0.84, rate=13.0, seed=3400)
    tremolo(buf, beat, 34.0, "E5", 2.0, 0.82, rate=13.0, seed=3410)
    pluck(buf, beat, 32.0, "A2", 4.0, 0.38,
          seed=3420, damping=0.998, bright=0.40, extra=1.00)
    for i, (pos, amp, pitch) in enumerate((
        (32.0, 0.86, 90.0), (33.0, 0.82, 94.0),
        (34.0, 0.88, 98.0), (35.0, 0.92, 102.0),
        (35.5, 0.96, 108.0), (35.75, 0.90, 112.0),
    )):
        drum(buf, beat, pos, amp, pitch, seed=3430 + i)
    for i, pos in enumerate((33.5, 34.5, 35.25)):
        drum(buf, beat, pos, 0.55, 104.0, seed=3450 + i)

    # 36~40 拍：扫弦
    for j, (pos, chord) in enumerate((
        (36.0, ["A3", "C4", "E4"]),
        (37.0, ["G3", "C4", "D4"]),
        (38.0, ["A3", "C4", "E4"]),
        (39.0, ["G3", "C4", "D4"]),
    )):
        strum(buf, beat, pos, chord, 1.0, 0.86, seed=3460 + j * 13)
        drum(buf, beat, pos, 0.80, 90.0 + j * 6, seed=3480 + j)

    # 40~44 拍：最后冲刺
    climax_b = [
        (40.0, "A5", 0.88), (40.25, "G5", 0.84),
        (40.5, "E5", 0.82), (40.75, "D5", 0.82),
        (41.0, "C5", 0.82), (41.25, "A4", 0.84),
        (41.5, "E5", 0.82), (41.75, "D5", 0.80),
        (42.0, "A4", 0.86), (42.25, "G4", 0.82),
        (42.5, "E4", 0.80), (42.75, "D4", 0.80),
        (43.0, "C4", 0.80), (43.25, "A3", 0.82),
        (43.5, "E4", 0.80), (43.75, "D4", 0.78),
    ]
    for i, (pos, name, amp) in enumerate(climax_b):
        pluck(buf, beat, pos, name, 0.25, amp,
              seed=3500 + i * 3, damping=0.995, bright=0.64, extra=0.50)

    # 44~48 拍：收束，尾音折回战鼓开场
    strum(buf, beat, 44.0, ["A3", "C4", "E4", "A4"], 2.4, 0.95, seed=3530)
    pluck(buf, beat, 44.0, "A2", 3.8, 0.40,
          seed=3535, damping=0.998, bright=0.40, extra=1.40)
    drum(buf, beat, 44.0, 1.0, 68.0, seed=3540)
    for i, (pos, amp, pitch) in enumerate((
        (45.0, 0.62, 84.0), (45.5, 0.54, 78.0),
        (46.0, 0.46, 74.0), (46.5, 0.38, 70.0),
    )):
        drum(buf, beat, pos, amp, pitch, seed=3550 + i)
    pluck(buf, beat, 46.0, "A2", 3.8, 0.38,
          seed=3570, damping=0.998, bright=0.38, extra=1.20)
    harmonic(buf, beat, 47.0, "A5", 2.4, 0.12, seed=3575)

    return loop_finalize(buf, total, wet=0.24, decay=2.6, seed=81,
                         tone=6200.0, target_rms=0.16,
                         comp_threshold=0.22, comp_ratio=2.2,
                         comp_attack=0.008, comp_release=0.18,
                         limit_ceiling=0.80)


TRACKS = [
    ("quanyue-hanxian.wav", "泉月寒弦", "琵琶 · 静 · 56 BPM", track_quanyue),
    ("shuangtian-guyan.wav", "霜天孤雁", "琵琶 + 低音 · 远 · 44 BPM", track_shuangtian),
    ("tiema-jinge.wav", "铁马金戈", "琵琶 · 燃 · 108 BPM", track_tiema),
    ("fenglei-yezhan.wav", "风雷夜战", "琵琶 + 战鼓 · 烈 · 104 BPM", track_fenglei),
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
        seam = float(abs(stereo[0, 0] - stereo[-1, 0]))
        print("  ->", path)
        print("     duration=%.2fs peak=%.3f rms=%.4f size=%.2fMB seam=%.4f"
              % (len(stereo) / SR, peak, rms,
                 os.path.getsize(path) / (1024.0 * 1024.0), seam))


if __name__ == "__main__":
    main()

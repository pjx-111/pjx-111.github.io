#!/usr/bin/env python3
"""
Generate original, royalty-free 古风-style WAV loops for the Gomoku project.

No samples, no copyrighted songs, no external audio. Everything is synthesized
from scratch with Python's standard library. The compositions intentionally do
not copy any existing melody.
"""
from __future__ import annotations

import math
import os
import random
import struct
import wave

SR = 22050  # sample rate; enough for calm background music, smaller files
BLACK_ROOT = 0

# Chinese pentatonic colour: C D E G A (no third-party samples)
PENTA = [
    130.81, 146.83, 164.81, 196.00, 220.00,       # C3 D3 E3 G3 A3
    261.63, 293.66, 329.63, 392.00, 440.00,       # C4 D4 E4 G4 A4
    523.25, 587.33, 659.25, 783.99, 880.00,       # C5 D5 E5 G5 A5
]

def midi_freq(semitones_from_c4: float) -> float:
    return 261.625565 * (2.0 ** (semitones_from_c4 / 12.0))

def add_pluck(buf: list[float], start_sec: float, freq: float, dur: float,
              velocity: float, sr: int = SR, brightness: float = 1.0) -> None:
    """A simple original plucked-string-like note."""
    n = max(1, int(dur * sr))
    start = int(start_sec * sr)
    for i in range(n):
        idx = start + i
        if idx >= len(buf):
            break
        t = i / sr
        # quick attack, natural decay, no sharp click
        env = math.exp(-5.2 * t) * (1.0 - math.exp(-85.0 * t))
        vib = 1.0 + 0.0015 * math.sin(2.0 * math.pi * 4.8 * t)
        fundamental = math.sin(2.0 * math.pi * freq * vib * t)
        harmonic2 = 0.16 * brightness * math.sin(4.0 * math.pi * freq * t)
        harmonic3 = 0.045 * brightness * math.sin(6.0 * math.pi * freq * t)
        buf[idx] += velocity * env * (fundamental + harmonic2 + harmonic3)

def add_pad(buf: list[float], start_sec: float, dur: float, freq: float,
            velocity: float, sr: int = SR) -> None:
    """Very quiet sustained tone underneath, to make loops feel spacious."""
    n = max(1, int(dur * sr))
    start = int(start_sec * sr)
    for i in range(n):
        idx = start + i
        if idx >= len(buf):
            break
        t = i / sr
        attack = 1.0 - math.exp(-3.0 * t)
        release = math.exp(-0.55 * t) if t > dur * 0.55 else 1.0
        env = attack * release
        buf[idx] += velocity * env * math.sin(2.0 * math.pi * freq * t)

def render_track(*, bpm: float, loop_beats: int, notes: list[tuple[float, float, float, float]],
                 pad_root: float, pad_fifth: float, pad_velocity: float,
                 brightness: float, volume: float) -> list[float]:
    duration = loop_beats * 60.0 / bpm
    n = int(duration * SR)
    buf = [0.0] * n

    # quiet harmonic bed; no drums, no vocals
    add_pad(buf, 0.0, duration, pad_root, pad_velocity, SR)
    add_pad(buf, 0.0, duration, pad_fifth, pad_velocity * 0.45, SR)

    seconds_per_beat = 60.0 / bpm
    for beat, freq, dur_beats, velocity in notes:
        start = beat * seconds_per_beat
        dur = dur_beats * seconds_per_beat
        add_pluck(buf, start, freq, dur, velocity * volume, SR, brightness)

    # normalize with headroom
    peak = max(1e-9, max(abs(x) for x in buf))
    scale = 0.88 / peak
    buf = [x * scale for x in buf]

    # tiny edge fades to avoid clicks; loop-friendly tails
    fade = min(int(0.04 * SR), len(buf) // 4)
    for i in range(fade):
        k = i / fade
        buf[i] *= k
        buf[-1 - i] *= k

    return buf

def write_wav(path: str, samples: list[float], sr: int = SR) -> None:
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        for s in samples:
            s = max(-1.0, min(1.0, s))
            w.writeframes(struct.pack("<h", int(round(s * 32767))))

def main() -> None:
    random.seed(20261130)  # deterministic original output
    out_dir = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "music")
    masters = os.path.join(out_dir, "masters")
    os.makedirs(out_dir, exist_ok=True)
    os.makedirs(masters, exist_ok=True)

    # Original compositions. These sequences are not copied from any song.
    tracks = [
        {
            "id": "moonlit-courtyard",
            "bpm": 72.0,
            "loop_beats": 32,
            "notes": [
                (0, 329.63, 2, 0.48), (2, 392.00, 1, 0.42), (3, 440.00, 1, 0.38),
                (4, 392.00, 2, 0.40), (6, 329.63, 1, 0.36), (7, 293.66, 1, 0.32),
                (8, 261.63, 3, 0.46), (11, 293.66, 1, 0.32), (12, 329.63, 2, 0.42),
                (14, 392.00, 2, 0.44), (16, 440.00, 2, 0.46), (18, 392.00, 1, 0.40),
                (19, 329.63, 1, 0.36), (20, 293.66, 2, 0.38), (22, 261.63, 1, 0.34),
                (23, 293.66, 1, 0.32), (24, 329.63, 2, 0.42), (26, 440.00, 1, 0.38),
                (27, 392.00, 1, 0.36), (28, 329.63, 2, 0.40), (30, 293.66, 2, 0.32),
            ],
            "pad_root": 130.81, "pad_fifth": 196.00, "pad_velocity": 0.035,
            "brightness": 0.9, "volume": 0.75,
        },
        {
            "id": "bamboo-rain",
            "bpm": 84.0,
            "loop_beats": 32,
            "notes": [
                (0, 392.00, 0.5, 0.38), (0.5, 440.00, 0.5, 0.34), (1, 523.25, 1, 0.40),
                (2, 440.00, 0.5, 0.34), (2.5, 392.00, 0.5, 0.32), (3, 329.63, 1, 0.36),
                (4, 293.66, 1, 0.34), (5, 329.63, 0.5, 0.32), (5.5, 392.00, 0.5, 0.34),
                (6, 440.00, 1, 0.38), (7, 523.25, 1, 0.40), (8, 587.33, 1, 0.42),
                (9, 523.25, 0.5, 0.36), (9.5, 440.00, 0.5, 0.32), (10, 392.00, 1, 0.36),
                (11, 329.63, 1, 0.34), (12, 293.66, 1, 0.32), (13, 329.63, 1, 0.34),
                (14, 392.00, 1, 0.36), (15, 440.00, 1, 0.38), (16, 392.00, 1, 0.36),
                (17, 329.63, 0.5, 0.32), (17.5, 293.66, 0.5, 0.30), (18, 261.63, 1, 0.34),
                (19, 293.66, 1, 0.32), (20, 329.63, 1, 0.36), (21, 392.00, 1, 0.38),
                (22, 440.00, 1, 0.40), (23, 392.00, 1, 0.36), (24, 329.63, 1, 0.34),
                (25, 293.66, 1, 0.32), (26, 261.63, 1, 0.32), (27, 293.66, 1, 0.32),
                (28, 329.63, 1, 0.36), (29, 392.00, 1, 0.38), (30, 440.00, 1, 0.40),
                (31, 392.00, 1, 0.36),
            ],
            "pad_root": 196.00, "pad_fifth": 293.66, "pad_velocity": 0.028,
            "brightness": 1.0, "volume": 0.68,
        },
        {
            "id": "mountain-stream",
            "bpm": 64.0,
            "loop_beats": 32,
            "notes": [
                (0, 523.25, 3, 0.34), (4, 440.00, 2, 0.32), (6, 392.00, 2, 0.30),
                (8, 329.63, 4, 0.34), (12, 392.00, 2, 0.30), (14, 440.00, 2, 0.32),
                (16, 523.25, 4, 0.34), (20, 587.33, 2, 0.32), (22, 523.25, 2, 0.30),
                (24, 440.00, 3, 0.32), (27, 392.00, 1, 0.28), (28, 329.63, 2, 0.30),
                (30, 293.66, 2, 0.28),
            ],
            "pad_root": 130.81, "pad_fifth": 196.00, "pad_velocity": 0.045,
            "brightness": 0.75, "volume": 0.62,
        },
        {
            "id": "ink-pavilion",
            "bpm": 58.0,
            "loop_beats": 32,
            "notes": [
                (0, 196.00, 4, 0.36), (4, 220.00, 2, 0.32), (6, 261.63, 2, 0.34),
                (8, 293.66, 4, 0.34), (12, 261.63, 2, 0.30), (14, 220.00, 2, 0.30),
                (16, 196.00, 4, 0.34), (20, 174.61, 2, 0.30), (22, 196.00, 2, 0.32),
                (24, 220.00, 3, 0.32), (27, 196.00, 1, 0.28), (28, 174.61, 4, 0.30),
            ],
            "pad_root": 98.00, "pad_fifth": 146.83, "pad_velocity": 0.05,
            "brightness": 0.8, "volume": 0.7,
        },
    ]

    for t in tracks:
        samples = render_track(
            bpm=t["bpm"],
            loop_beats=t["loop_beats"],
            notes=t["notes"],
            pad_root=t["pad_root"],
            pad_fifth=t["pad_fifth"],
            pad_velocity=t["pad_velocity"],
            brightness=t["brightness"],
            volume=t["volume"],
        )
        master = os.path.join(masters, t["id"] + ".wav")
        deployed = os.path.join(out_dir, t["id"] + ".wav")
        write_wav(master, samples, SR)
        write_wav(deployed, samples, SR)
        print("wrote", deployed, len(samples), "samples")

if __name__ == "__main__":
    main()

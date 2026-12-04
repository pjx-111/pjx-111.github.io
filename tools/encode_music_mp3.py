#!/usr/bin/env python3
"""Encode the final 32 kHz WAV loops as small MP3 files for web playback.

The game decodes these MP3s with Web Audio and loops them from
MUSIC_ENCODER_DELAY (in audio.js) so the LAME encoder delay does not
create a gap at the loop point.
"""

import os

import lameenc
from scipy.io import wavfile

TRACKS = [
    "quanyue-hanxian",
    "shuangtian-guyan",
    "tiema-jinge",
    "fenglei-yezhan",
]

SAMPLE_RATE = 32000
BITRATE_KBPS = 160


def main() -> None:
    here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    music_dir = os.path.join(here, "music")
    for name in TRACKS:
        wav_path = os.path.join(music_dir, name + ".wav")
        mp3_path = os.path.join(music_dir, name + ".mp3")
        sr, pcm = wavfile.read(wav_path)
        if sr != SAMPLE_RATE or pcm.dtype.name != "int16" or pcm.ndim != 2:
            raise SystemExit(
                "unexpected WAV format: %s (%s Hz, %s, %sD)"
                % (wav_path, sr, pcm.dtype, pcm.ndim)
            )
        enc = lameenc.Encoder()
        enc.set_in_sample_rate(sr)
        enc.set_bit_rate(BITRATE_KBPS)
        enc.set_channels(pcm.shape[1])
        enc.set_quality(2)
        enc.silence()
        data = enc.encode(pcm.tobytes())
        data += enc.flush()
        with open(mp3_path, "wb") as fh:
            fh.write(data)
        print(
            "%-24s %6.2fs  %5.1f KB -> %s"
            % (
                name + ".wav",
                pcm.shape[0] / sr,
                len(data) / 1024,
                os.path.basename(mp3_path),
            )
        )


if __name__ == "__main__":
    main()

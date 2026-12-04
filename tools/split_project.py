#!/usr/bin/env python3
"""One-time splitter: inline style/script -> style.css / game.js / audio.js."""
from __future__ import annotations

import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
INDEX = os.path.join(ROOT, "index.html")

MUSIC_HTML = """    <section class="panel music-panel" aria-labelledby="musicTitle">
      <h2 id="musicTitle" class="music-title">背景音乐</h2>
      <p class="music-original">原创古风循环 · 不使用外部音乐</p>
      <label class="toggle music-toggle">
        <input type="checkbox" id="musicToggle" checked>
        <span class="switch" aria-hidden="true"></span>
        <span>背景音乐</span>
      </label>
      <div class="music-row">
        <label for="musicTrack">曲目</label>
        <select id="musicTrack">
          <option value="moonlit-courtyard">月下空庭</option>
          <option value="bamboo-rain">竹雨清风</option>
          <option value="mountain-stream">山溪留白</option>
          <option value="ink-pavilion">墨楼夜思</option>
        </select>
      </div>
      <div class="music-row">
        <label for="musicVolume">音量</label>
        <input type="range" id="musicVolume" min="0" max="100" value="25">
      </div>
      <div class="music-row">
        <button type="button" id="musicPreview">试听 8 秒</button>
      </div>
      <div id="musicStatus" class="music-status" aria-live="polite"></div>
    </section>"""

MUSIC_CSS = """
/* ---------------- 原创背景音乐 ---------------- */
.music-panel h2 {
  margin: 0 0 4px;
  font-size: 15px;
  letter-spacing: 0.04em;
  color: var(--accent);
}
.music-original {
  margin: 0 0 12px;
  font-size: 11px;
  color: var(--text-dim);
}
.music-toggle { margin-bottom: 10px; }
.music-row {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 9px 0;
  font-size: 12.5px;
  color: var(--text-dim);
}
.music-row label { flex: 0 0 auto; }
#musicTrack {
  flex: 1 1 auto;
  min-width: 0;
  font: inherit;
  font-size: 13px;
  color: var(--text);
  background: rgba(0,0,0,0.25);
  border: 1px solid var(--panel-border);
  border-radius: 8px;
  padding: 7px 8px;
}
#musicVolume { flex: 1 1 auto; accent-color: var(--accent); min-width: 0; }
#musicPreview { width: 100%; min-height: 40px; }
.music-status {
  min-height: 18px;
  margin-top: 8px;
  font-size: 11px;
  line-height: 1.6;
  color: var(--text-dim);
}
"""

def main() -> None:
    html = open(INDEX, encoding="utf-8").read()

    style_match = re.search(r"<style>(.*?)</style>", html, re.S)
    if not style_match:
        raise RuntimeError("no inline <style> found")
    style = style_match.group(1).strip() + "\n" + MUSIC_CSS
    with open(os.path.join(ROOT, "style.css"), "w", encoding="utf-8") as f:
        f.write(style)
    html = re.sub(r"<style>.*?</style>", '<link rel="stylesheet" href="style.css">', html, count=1, flags=re.S)

    script_match = re.search(r"<script>(.*?)</script>", html, re.S)
    if not script_match:
        raise RuntimeError("no inline <script> found")
    js = script_match.group(1).strip()

    # remove old inline sound engine; it moves to audio.js
    audio_start = js.find("  /* ============================================================\n   * 音效（Web Audio 合成，无外部资源）")
    audio_end = js.find("  /* ============================================================\n   * 输入", audio_start)
    if audio_start != -1 and audio_end != -1:
        js = js[:audio_start] + js[audio_end:]
    else:
        raise RuntimeError("could not find inline audio section")

    js = js.replace("  let soundsEnabled = true;\n  let audioCtx = null, masterGain = null, noiseBuffer = null;\n", "")

    for name in ["playStoneSound", "playWinSound", "playDrawSound"]:
        js = js.replace(name + "(", "WuziqiAudio." + name + "(")
    js = js.replace("setSoundEnabled(", "WuziqiAudio.setSoundEnabled(")
    js = js.replace("initAudio(", "WuziqiAudio.initAudio(")

    js = js.replace('  soundToggle.addEventListener("change", () => WuziqiAudio.setSoundEnabled(soundToggle.checked));\n', "")
    js = js.replace('  document.addEventListener("pointerdown", WuziqiAudio.initAudio, { once: true });\n', "")
    js = js.replace('  document.addEventListener("pointerdown", initAudio, { once: true });\n', "")

    js = js.replace("      clearPending();                 // 页面隐藏时不保留待确认，回来不自动落子",
                    "      clearPending();                 // 页面隐藏时不保留待确认，回来不自动落子\n      WuziqiAudio.onVisibilityChange(true);")
    js = js.replace("    } else {\n      lastFrame = performance.now();\n      requestRender();",
                    "    } else {\n      lastFrame = performance.now();\n      WuziqiAudio.onVisibilityChange(false);\n      requestRender();")

    js = js.replace("  playBoardSweep(650);\n})();", "  playBoardSweep(650);\n  WuziqiAudio.initUI();\n})();")

    with open(os.path.join(ROOT, "game.js"), "w", encoding="utf-8") as f:
        f.write(js + "\n")

    html = re.sub(r"<script>.*?</script>", '<script src="audio.js"></script>\n<script src="game.js"></script>', html, count=1, flags=re.S)

    marker = "  </div>\n</main>"
    if marker in html:
        html = html.replace(marker, MUSIC_HTML + "\n" + marker, 1)
    else:
        raise RuntimeError("could not find .controls end")

    with open(INDEX, "w", encoding="utf-8") as f:
        f.write(html)

if __name__ == "__main__":
    main()

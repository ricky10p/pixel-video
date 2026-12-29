# pixel-video — Nullholt Pixel Bio-Physics & Micro-Science Engine (v6.0)

Pure-code **`1080×1920 @ 60fps`** studio-grade retro pixel-art educational Short engine (based on `@Nullholt`). Generates wordless micro-science & biological physics simulations with **zero AI video**, **zero AI images**, and **zero voiceover**, grounded in real-world scientific references.

## Repository Contents

```text
pixel-video/
├── SKILL.md                  # Full v6.0 production pipeline & visual/audio laws
├── AGENTS.md                 # Instructions for AI coding agents (Antigravity, Claude, Cursor, Codex, Gemini)
├── README.md                 # Quick-start guide
├── requirements.txt          # Python dependencies
├── package.json              # Node version + `npm test`
├── examples/tooth-cavity/    # Complete example: scene, audio timeline, commands
├── tests/                    # Tests for the QA, audit, font and browser lookup
└── scripts/
    ├── engine_core.js        # Browser core (window.NullholtCore): C1 camera, Bayer shadows, metaballs, 5x7 font, EN/ID HUD
    ├── audio_core.py         # Python DSP synth, stereo panning, & Anti-Gibbs EBU R128 mastering (-14 LUFS / <= -1.5 dBTP)
    ├── fetch_refs.py         # Stage 0.5 Wikimedia Commons real photo & scientific diagram fetcher
    ├── chrome_cdp.mjs        # Shared headless-Chromium launcher used by the two scripts below
    ├── smoke_qa.mjs          # Pre-render QA + automated Corner Leak, HUD Overlap/Clip, & Background Contrast lint
    └── render_master.mjs     # Adaptive-worker lossless Chrome CDP -> flags=neighbor BT.709 renderer + Stage 5 audit
```

## Prerequisites

- **Python 3.10+** with the packages in `requirements.txt` (`pip install -r requirements.txt`)
- **Node.js 22+** (native `WebSocket` & `fetch`)
- **Headless Chromium** (any installed Playwright Chromium, Google Chrome, or Chromium is found automatically; `CHROME_BIN` overrides it)
- **FFmpeg & FFprobe 5.1+** (`libx264`, `aac`, `loudnorm`, `alimiter`, `ebur128`)

## How to Use

### 1. As an Agent Skill (Recommended)
Install this repository directly as a skill folder (for Antigravity, Claude Code, Cursor, Codex, or Gemini CLI), or open it directly as a workspace—`AGENTS.md` automatically directs your agent to follow `SKILL.md` and reuse `scripts/`.

Example prompt to your agent:
> *"Buat video pixel-art 1080p60 berdurasi 32 detik menggunakan skill di repo ini tentang **How a Tooth Gets a Cavity**."*

### 2. Running the Bundled CLI Pipeline Manually

For a scene you can run right away, see [`examples/tooth-cavity`](./examples/tooth-cavity/README.md).

```bash
# Stage 0.5 — Fetch real scientific reference photos & diagrams
python3 scripts/fetch_refs.py \
  --out ./project/refs \
  --queries "human tooth cross section diagram" "dental caries cross section"

# Stage 3 — Synthesize & master -14 LUFS Anti-Gibbs audio (import audio_core.py in build_audio.py)
python3 ./project/build_audio.py

# Stage 4 — Pre-render Smoke QA (0 black corners, 0 HUD overlap, 0 low-contrast floating labels)
node scripts/smoke_qa.mjs --scene ./project/render/scene.html --qa-dir ./project/qa

# Stage 5 — Adaptive-worker lossless Chrome CDP -> flags=neighbor BT.709 MP4 + built-in audit
node scripts/render_master.mjs \
  --scene ./project/render/scene.html \
  --audio ./project/audio/master_final.wav \
  --out ./project/output/final_pixel_1080p60.mp4 \
  --preset medium \
  --audit
```

Both `smoke_qa.mjs` and `render_master.mjs --audit` exit with status `1` when any gate fails. To audit an existing MP4 without rendering, use `render_master.mjs --audit-only --out <file.mp4>`.

### 3. Running the Tests

```bash
npm test
```

## Key Standards Enforced (v6.0)

- **Stage 0.5 Reference-Grounded Anatomy:** Always fetch and inspect real photos/diagrams before writing `scene.html`.
- **Visual Craftsmanship:** 3-tier value hierarchy, Bayer contact shadows (`drawContactShadow`), squash-and-stretch (`squashStretch`), automatic subject-clearance callouts (`subjectTopSy`), angled lateral tool entry, and optional 1-toggle `EN`/`ID` HUD localization (`pickText`).
- **First-Pass Broadcast Audio:** `loudnorm` → `lowpass=f=15500` → `alimiter=-2.8dB` guarantees `-14.0 ± 0.5 LUFS` and `<= -1.5 dBTP` post-AAC on pass #1.
- **Pixel-Perfect Output:** `1080×1920`, `60fps` CFR, `H.264 High@L4.2`, `yuv420p`, `BT.709 (tv)`, `flags=neighbor`, `0` decode errors.

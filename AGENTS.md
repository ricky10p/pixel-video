# AGENTS.md

This repository contains the **Nullholt Universal Pixel Micro-Science & Bio-Physics Engine (v6.0 Studio Modular Kit)** for generating pure-code `1080×1920 @ 60fps` retro pixel-art educational Shorts.

## Mandatory Workflow for AI Agents

1. **Read [`SKILL.md`](./SKILL.md) completely before doing any work.** It defines the exact architecture, visual laws, audio laws, and Stage 0–5 QA gates.
2. **Reuse the bundled modules in [`scripts/`](./scripts/)** — never rewrite boilerplate from scratch:
   - Copy `scripts/engine_core.js` into `./project/render/engine_core.js` and load it in `scene.html` via `<script src="./engine_core.js"></script>` (`const C = window.NullholtCore;`).
   - Import `scripts/audio_core.py` in `./project/build_audio.py` and master every track through `master_audio_ebu_r128()` (enforces Anti-Gibbs `lowpass=f=15500` → `alimiter=-2.8dB`).
   - Run `scripts/fetch_refs.py` for Stage 0.5 reference gathering, `scripts/smoke_qa.mjs` for Stage 4 QA, and `scripts/render_master.mjs --audit` for Stage 5 rendering and verification.
   - Copy `scripts/chrome_cdp.mjs` together with `smoke_qa.mjs` and `render_master.mjs`; both import it. See `examples/tooth-cavity/` for a complete scene and audio timeline.
3. **Never skip Stage 0.5 (Real Visual References):** Always fetch and visually inspect 3–6 real photos/scientific diagrams in `./project/refs/` before writing `scene.html`, then compare QA frames against them.
4. **Hard Quality Gates (Must All Pass Before Delivery):**
   - `scripts/smoke_qa.mjs`: `0` black corners, `0` HUD overlap/clip violations, `0` low-contrast floating labels, `0` scene errors (exit status `0`), plus visual inspection of `verify_sheet.jpg`, `sequence_strips.jpg`, and 5–6 full-res PNGs.
   - `scripts/render_master.mjs --audit` (exit status `0`): `0` FFmpeg decode errors, `1080×1920` `60/1` CFR `H.264 High@L4.2` `yuv420p` `bt709 (tv)` `flags=neighbor`, post-AAC integrated loudness `-14.0 ± 0.5 LUFS`, post-AAC true peak `<= -1.5 dBTP`, and visual inspection of `qa/spot_1..3.png`.
   - Clean up temporary `.mkv` segments, `qa/tmp_frames/`, `qa/spot_*.png`, and `audio/master_pre.wav` after audit passes.
5. **Keep Repository Clean:** Do not commit rendered `.mp4`/`.mkv`/`.wav` outputs or temporary project folders back into this skill repository unless explicitly requested by the user.

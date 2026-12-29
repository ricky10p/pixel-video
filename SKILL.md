---
name: nullholt-pixel-bio-physics-engine
description: >
  Pure-code 1080x1920 60fps studio-grade retro pixel-art Universal Micro-Science & Biological Physics
  simulation Short engine (v6.0 Studio Modular Kit, based on @Nullholt). Zero AI video, zero AI images,
  zero voiceover needed (global wordless format with optional EN/ID 1-toggle HUD localization). Bundles
  reusable production scripts (scripts/engine_core.js, scripts/audio_core.py, scripts/fetch_refs.py,
  scripts/smoke_qa.mjs, scripts/render_master.mjs). Mandates Stage 0.5 real-world photo & scientific
  diagram research before coding; enforces 3-tier value hierarchy, Bayer contact shadows, squash-and-stretch
  secondary motion, automatic subject-clearance callouts & angled lateral instrument entry, dedicated
  full-screen Tier 3 cellular/molecular macro via microscope slit wipe, verified top-left metaball lighting,
  dynamic stereo panning + Anti-Gibbs EBU R128 mastering (lowpass=15.5kHz -> alimiter=-2.8dB for guaranteed
  -14 LUFS & <= -1.5 dBTP post-AAC on pass #1), automated HUD/corner/background-contrast lint, and
  adaptive-worker optimizeForSpeed lossless Chrome CDP -> flags=neighbor BT.709 with built-in Stage 5 audit.
---

# NULLHOLT // UNIVERSAL PIXEL MICRO-SCIENCE & BIO-PHYSICS ENGINE (v6.0 STUDIO MODULAR KIT)
> **Pure-Code Broadcast-Grade `1080×1920 @ 60fps` Wordless Educational Pixel-Art Shorts (`24s–36s`)**
> Zero AI video, zero AI images, zero voiceover required — **grounded in real scientific visual references**, backed by **6 bundled production engine scripts**, and built for **instant mobile comprehension** across **Biology/Anatomy, Materials/Chemistry, Civil Engineering/Nature, Mycology/Food Science, and Mechanical Physics**.

---

## 0. BUNDLED SKILL RESOURCES (FETCH FIRST — ZERO BOILERPLATE REWRITING!)
Before starting any new video project, call `get_skill_resources` for `nullholt-pixel-bio-physics-engine` with these 6 bundled scripts and copy them directly into `./project/render/` and `./project/scripts/`:
- `scripts/engine_core.js` — Zero-dependency browser core (`window.NullholtCore`): seeded PRNG (`mulberry32`), `BAYER4`, `fillPixelCircle`, `drawBayerGlow`, `drawContactShadow`, `squashStretch`, `pickText` (`EN`/`ID` localization), verified top-left key-light `renderPixelMetaballs`, Fritsch-Carlson `C1` Hermite camera (`evalHermiteTrack`, `solveSafeCamera`, `worldToScreen`), `5×7` pixel font + 12 `MICRO_ICONS`, clarity-first HUD widgets (`drawTimeBadge`, `drawVerticalGauge`, `drawLayerPills`, `drawCalloutWithClearance` with automatic `subjectTopSy` & gauge/minimap clearance), `compositeToOut`, and `compositeSlitWipe`.
- `scripts/audio_core.py` — Reusable Python NumPy/SciPy DSP engine: band-limited `pulse_wave`, `tri_wave`, Butterworth filters, static & dynamic moving stereo panning (`add_stereo`, `add_stereo_moving`), humanized micro-pitch `sfx_bubble_pop`, `sfx_tension_riser`, `sfx_slit_whoosh`, `sfx_heartbeat_vein`, `sfx_victory_chime`, `sfx_vcr_rewind`, `build_adaptive_music_bed`, and **First-Pass Anti-Gibbs EBU R128 mastering (`master_audio_ebu_r128`)**.
- `scripts/fetch_refs.py` — Automated Stage 0.5 Wikimedia Commons scientific diagram & real-photo fetcher.
- `scripts/chrome_cdp.mjs` — Shared Chromium launcher imported by the two CLIs below. Always copy it next to them.
- `scripts/smoke_qa.mjs` — Universal CLI pre-render visual QA & triple automated linter (Corner Leaks + HUD Overlap/Clip + **Background Luminance Contrast Lint**).
- `scripts/render_master.mjs` — Universal CLI adaptive-worker Chrome CDP (`optimizeForSpeed: true`) → lossless `crf 0 yuv444p` → `flags=neighbor` BT.709 master renderer with built-in `--audit` Stage 5 gate.

### Dependency Audit & Interactive Boot
- Verify local tools: `python3` (`numpy`, `scipy`, `Pillow`), `node` v22+, headless Chromium (found automatically, or set `CHROME_BIN`), `ffmpeg` & `ffprobe` (`libx264`, `aac`, `loudnorm`, `alimiter`, `ebur128`).
- Confirm only missing parameters before Stage 0.5:
  1. **Topic & Domain** (e.g., *tooth cavity & UV filling*, *tree roots cracking asphalt*, *popcorn popping*, *blood clot healing*, *lightning strike*).
  2. **Deepest Tier 3 Mechanism & Ending Style** (e.g., *3-stage VCR rewind*, *seamless loop*, or *restored finale*).
  3. **Duration & HUD Language** (`24s–36s`, `1080×1920 @ 60fps`; default global `LANG = 'EN'` or instant toggle `'ID'`).

### Workspace Layout
```text
./project/
├── refs/                 # Stage 0.5 real-world photos & scientific diagrams + wiki_meta.json
├── audio/                # master_final.wav (-14 LUFS) + master_listen.mp3
├── render/
│   ├── engine_core.js    # Copied directly from bundled scripts/engine_core.js
│   ├── scene.html        # Topic-specific anatomy/physics/storyline (loads ./engine_core.js)
│   ├── chrome_cdp.mjs    # Copied directly from bundled scripts/chrome_cdp.mjs
│   ├── smoke_qa.mjs      # Copied directly from bundled scripts/smoke_qa.mjs
│   ├── render_master.mjs # Copied directly from bundled scripts/render_master.mjs
│   └── segs/             # Temp lossless MKV segments (cleaned post-Stage 5)
├── qa/                   # verify_sheet.jpg + sequence_strips.jpg
├── audio_core.py         # Copied directly from bundled scripts/audio_core.py
├── build_audio.py        # Topic-specific foley timeline importing audio_core.py
└── output/
    └── final_pixel_<topic>_1080p60.mp4
```

---

## 1. MANDATORY STAGE 0.5: VISUAL REFERENCE & SCIENTIFIC DIAGRAM RESEARCH
**NEVER code `scene.html` from memory alone.** Before authoring a single line of simulation code:
1. Run `python3 scripts/fetch_refs.py --out ./project/refs --queries "<exterior photo>" "<anatomical/cross-section diagram>" "<microscopic/SEM mechanism>"` (and supplement with `google_search` if needed) to collect 3–6 real visual references.
2. Visually inspect EVERY downloaded reference with `view_file`.
3. **Lock the Reference Visual Blueprint:** Write down exact exterior silhouettes, internal layer thickness ratios, organic junction curves, natural material palettes, and authentic physical failure/recovery mechanisms observed in the references (e.g., molar twin cusps + lateral DEJ caries mushroom; pericarp/endosperm/germ ratios; asphalt/gravel/loam strata).
4. Keep `./project/refs/` intact so Stage 4 QA compares rendered frames side-by-side against reality.

---

## 2. STAGE 1–2: v6.0 STUDIO VISUAL CRAFTSMANSHIP & COMPOSITION LAWS (`render/scene.html`)
Load `./engine_core.js` (`const C = window.NullholtCore;`) and build cleanly on top of it:

1. **3-Tier Value Hierarchy Lock (Instant Mobile Focus < 0.2s):**
   - **Backdrop (20–30% luminance):** Calm, low-saturation studio/sky/oral navy backdrop so subjects pop effortlessly.
   - **Primary Subject (65–95% luminance):** Crisp reference-grounded anatomy/materials with `4×4` Bayer shading, hue-shifted cool shadows → warm highlights, and 1px dark outer contours.
   - **Active Physics / Energy Accents (High-contrast neon):** Acid lime, electric gold/white nerve lightning, cyan UV/water spray, or magma crimson force arrows (`↑`, `↓`, `← →`) that never cross callout leader lines.
2. **Bayer Contact Shadows & Secondary Motion (Zero Flat/Stiff Frames):**
   - Use `C.drawContactShadow` wherever objects approach or sit over layers (falling food over teeth, tools hovering over enamel, lifted concrete slabs over dark sub-base shadows) so depth reads instantly in 3D retro style.
   - Apply `C.squashStretch` (anticipation → impact squish → damped settle) on key impacts and maintain continuous subtle **idle micro-life** (drifting wet specular glints, subtle microvascular pulses, tiny floating steam/dust/mineral crumbs).
3. **Subject Clearance & Angled Lateral Instrument Law (Zero Cluttered Callouts):**
   - Always pass `subjectTopSy` into `C.drawCalloutWithClearance` so floating micro callouts automatically stay cleanly in the dark open space above bright subjects (`>= 20px` above white crowns/foam/snow).
   - **Angled Lateral Entry:** Every intervention instrument or tool (dental contra-angle bur, composite nozzle, UV curing wand, syringe, tweezers, pot handle) MUST enter **diagonally/laterally from the side** (e.g. upper-right) — NEVER drop a thick vertical shaft straight down through the top-center callout zone!
4. **Dedicated Full-Screen Tier 3 Cellular/Molecular Macro (`cellCanvas` `270×480`):**
   - Transition via horizontal cyan microscope slit wipe (`C.compositeSlitWipe`) into a full-screen `270×480` macro view (e.g., hexagonal enamel prisms & bacterial biofilm, giant starch granules & bouncing H₂O steam molecules, root cells wedging limestone boulders).
   - Fill the **entire `MH` (`480px`) backdrop** behind dissolving/fracturing layers so eroded pits reveal rich fluid/sub-layer color instead of black canvas seams.
5. **Verified Pixel Physics Primitives:**
   - **Circular Elements:** Always use `C.fillPixelCircle` for droplets, bubbles, cells, and donuts — never boxy `fillRect` blobs.
   - **Metaballs:** Always use `C.renderPixelMetaballs` (locks verified top-left key lighting `grad = (aUL - a) * 0.65 + (a - aDR) * 0.55`).
   - **Rigid-Body Fractures:** Pre-bake fractured plates/slabs onto offscreen canvases and rotate with `imageSmoothingEnabled = false` over shaded cavity beds.
   - **1-Toggle Localization (`LANG`):** Store all title, strata pill, time-badge, and callout strings as `{ EN: '...', ID: '...' }` dictionaries resolved via `C.pickText(entry, LANG)`.
6. **Deterministic Multi-Worker & Rewind Contract:**
   - Expose `window.TOTAL_FRAMES`, `window.FPS` (`60`), `window.renderFrame(f)`, `window.getHudAudit()`, and optional `window.QA_KEY_TIMES` / `window.QA_STRIP_TIMES`.
   - Use a single `C.mulberry32(seed)` and fixed `dt = 1/60` in `advanceToFrame(targetF)` (resetting cleanly if `targetF < curFrame`) so parallel workers and 3-stage VCR rewind are bit-identical.

---

## 3. STAGE 3: SPATIAL AUDIO & FIRST-PASS ANTI-GIBBS MASTERING (`build_audio.py`)
Import `audio_core.py` and keep one shared beat/climax timestamp table synced 1:1 with `scene.html`:
- **Dynamic Music Bed:** Use `build_adaptive_music_bed` with a `4th-order 540Hz` Butterworth muffled internal-body pocket during macro/micro sections and smooth climax ducks.
- **Spatial & Humanized Foley:** Use `add_stereo_moving` to pan sweeping tools/impacts across L/R matching screen X motion, `sfx_bubble_pop` with randomized micro-pitch so fizz/bubbles never sound robotic, and `sfx_tension_riser` before major climaxes (rupture, pop, crack, nerve zap).
- **Mandatory First-Pass Anti-Gibbs EBU R128 Law (`master_audio_ebu_r128`):**
  - High-frequency square-wave harmonics cause AAC MDCT Gibbs ringing (+1.0–1.8 dB peak overshoot if unfiltered).
  - `master_audio_ebu_r128` automatically runs:
    1. Transparent pre-tamer `tanh(mix * 0.88) / 0.88`
    2. 2-pass linear `loudnorm=I=-13.9:TP=-2.6:LRA=5.5:linear=true`
    3. **`lowpass=f=15500`** (eliminates ultrasonic aliasing spikes without dulling retro sparkle)
    4. **`alimiter=limit=-2.8dB:attack=2:release=40:level=false`**
  - Guarantees final post-AAC MP4 lands at **`-14.0 ± 0.5 LUFS`** and **`<= -1.5 dBTP`** on the very first pass!

---

## 4. STAGE 4: TRIPLE-LINT SMOKE QA & REFERENCE COMPARISON (`smoke_qa.mjs`)
Run:
```bash
node render/smoke_qa.mjs --scene render/scene.html --qa-dir qa
```
The script exits with status `1` unless ALL 4 automated checks pass with **0 violations**:
1. **Corner Leak Lint:** `0 black corners found` across all keyframes.
2. **HUD Overlap & Clip Lint:** `0 overlap/clip violations` from `window.getHudAudit()`.
3. **Background Luminance Contrast Lint:** `0 low-contrast floating labels found` (flags unboxed white text sitting over bright `> 155` luma pixels).
4. **Scene Errors:** `0` exceptions from `scene.html`, `window.getHudAudit()` defined, and no HUD character missing from the `5×7` font.

Then visually inspect via `view_file`:
- `qa/verify_sheet.jpg` and `qa/sequence_strips.jpg`
- **5–6 full-res `1080×1920` PNGs** (`qa/tmp_frames/key_*.png`) compared side-by-side against `./project/refs/`.
- Fix every silhouette, layer-ratio, contrast, lighting, or instrument-clearance issue and re-run `smoke_qa.mjs` until spotless before full rendering.

---

## 5. STAGE 5: ADAPTIVE-WORKER RENDER, HARD FINAL AUDIT & CLEANUP (`render_master.mjs`)
Run the universal renderer with built-in Stage 5 audit:
```bash
node render/render_master.mjs \
  --scene render/scene.html \
  --audio audio/master_final.wav \
  --out output/final_pixel_<topic>_1080p60.mp4 \
  --preset medium \
  --audit
```
*(Use `--preset slow` for final archive bitrate optimization if desired; both preserve razor-sharp `flags=neighbor` lossless-source pixel edges at `-crf 17` BT.709.)*

`--audit` checks gates 1–3 and exits with status `1` if any fails. Verify ALL 4 Stage 5 Hard Final Gates before delivery:
1. **Zero Decode Errors:** `ffmpeg -v error -i <output.mp4> -f null -` exits `0` with empty stderr.
2. **Stream & Color Audit (`ffprobe`):** `1080×1920`, `60/1` CFR, `H.264 High@L4.2`, `yuv420p`, `bt709 (tv)`, `SAR 1:1`, `AAC LC 48000 Hz` stereo.
3. **Post-AAC Loudness Audit (`ebur128=peak=true` on final MP4):** Integrated `-14.0 ± 0.5 LUFS` and True Peak `<= -1.5 dBTP`.
4. **Encoded Spot-Frame Check & Cleanup:** Visually inspect the 3 extracted encoded MP4 spot frames (`qa/spot_1.png`, `qa/spot_2.png`, `qa/spot_3.png`) via `view_file`, then clean up temp files (`render/segs/*.mkv`, `render/segs/concat.txt`, `qa/tmp_frames`, `qa/spot_*.png`, `audio/master_pre.wav`), keeping `./project/refs/`, `qa/*.jpg`, `audio/master_listen.mp3`, and final MP4 intact.

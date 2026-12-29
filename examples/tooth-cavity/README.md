# Example: How a Tooth Gets a Cavity

A complete 24-second Short built with this kit: sugar, acid, dissolving enamel rods, spread into dentin, nerve pain, and a resin filling.

Run from the repository root:

```bash
python3 examples/tooth-cavity/build_audio.py
node scripts/smoke_qa.mjs --scene examples/tooth-cavity/render/scene.html --qa-dir examples/tooth-cavity/qa
node scripts/render_master.mjs \
  --scene examples/tooth-cavity/render/scene.html \
  --audio examples/tooth-cavity/audio/master_final.wav \
  --out examples/tooth-cavity/output/final_pixel_tooth-cavity_1080p60.mp4 \
  --audit
```

Open `render/scene.html?lang=ID` for the Indonesian HUD. To render it, change the `LANG` fallback in `scene.html` to `'ID'`.

## Science behind the picture

- Tooth mineral starts dissolving below about pH 5.5, and enamel rods run perpendicular to the enamel-dentin junction ([dentalcare.com](https://www.dentalcare.com/en-us/ce-courses/ce714/enamel)).
- A cavity that starts in a pit is narrow at the surface and widest at the enamel-dentin junction ([PMC4191113](https://pmc.ncbi.nlm.nih.gov/articles/PMC4191113/)).

The anatomy was drawn from written sources only. The Stage 0.5 photo references were **not** fetched, because Wikimedia Commons was unreachable where this example was made. Proportions and the time labels are illustrative, so compare them with real references before publishing the video.

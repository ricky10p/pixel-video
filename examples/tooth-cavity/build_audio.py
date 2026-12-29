#!/usr/bin/env python3
"""Foley and music timeline for the tooth-cavity example. Beats mirror `T` in render/scene.html."""
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[1] / "scripts"))
import audio_core as A  # noqa: E402

DUR = 24.0
SUGAR_LAND = [1.0, 1.5, 2.0]
ACID, MACRO_IN, MACRO_OUT, PAIN = 3.6, 8.0, 13.2, 15.6
DRILL, FILL, CURE, DONE = 17.0, 19.2, 20.6, 22.0


def drill_whirr(dur, rng):
    n = int(dur * A.SR)
    t = np.arange(n) / A.SR
    freq = 1250 + 160 * np.sin(2 * np.pi * 2.3 * t)
    tone = np.sin(2 * np.pi * np.cumsum(freq) / A.SR) * 0.35
    grit = A.bp_filter(rng.normal(0, 1, n), 1800, 5200) * 0.3
    return (tone + grit) * A.smoothstep(0, 0.15, t) * (1 - A.smoothstep(dur - 0.2, dur, t))


def main():
    rng = np.random.default_rng(2024)
    n = int(DUR * A.SR)
    t = np.arange(n) / A.SR
    muffle = A.smoothstep(MACRO_IN, MACRO_IN + 0.5, t) * (1 - A.smoothstep(MACRO_OUT, MACRO_OUT + 0.4, t))
    duck = 1 - 0.55 * A.smoothstep(PAIN - 0.3, PAIN, t) * (1 - A.smoothstep(DRILL, DRILL + 0.5, t))
    mix = A.build_adaptive_music_bed(DUR, muffle_mask=muffle, duck_mask=duck, rng=rng) * 1.3

    for at, pan in zip(SUGAR_LAND, (-0.3, 0.3, 0.0)):
        A.add_stereo(mix, A.sfx_label_blip(330.0, 0.12), at, 0.35, pan)
    for at in np.arange(ACID, MACRO_IN, 0.27):
        A.add_stereo(mix, A.sfx_bubble_pop(620, rng), at, 0.16, rng.uniform(-0.4, 0.4))
    for at in np.arange(MACRO_IN + 0.5, MACRO_OUT, 0.16):
        A.add_stereo(mix, A.sfx_bubble_pop(420, rng), at, 0.22, rng.uniform(-0.7, 0.7))
    A.add_stereo(mix, A.sfx_slit_whoosh(True, 0.5, rng), MACRO_IN, 0.6)
    A.add_stereo(mix, A.sfx_slit_whoosh(False, 0.5, rng), MACRO_OUT - 0.1, 0.6)
    A.add_stereo(mix, A.sfx_tension_riser(1.6, rng=rng), PAIN - 1.6, 0.6)
    for at in (PAIN, PAIN + 0.5, PAIN + 1.0):
        A.add_stereo(mix, A.sfx_heartbeat_vein(), at, 0.6)
    A.add_stereo_moving(mix, drill_whirr(FILL - DRILL - 0.6, rng), DRILL + 0.4, 0.28, 0.5, 0.0)
    for at in np.arange(FILL + 0.3, CURE - 0.1, 0.2):
        A.add_stereo(mix, A.sfx_bubble_pop(300, rng), at, 0.2, 0.1)
    for at in (CURE + 0.4, CURE + 0.8, CURE + 1.2):
        A.add_stereo(mix, A.sfx_label_blip(1320.0), at, 0.25, 0.2)
    A.add_stereo(mix, A.sfx_victory_chime(), DONE + 0.4, 0.45)

    mix *= (1 - A.smoothstep(DUR - 0.4, DUR, t))[:, None]
    A.master_audio_ebu_r128(mix, str(HERE / "audio"))


if __name__ == "__main__":
    main()

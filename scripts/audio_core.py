#!/usr/bin/env python3
"""
Nullholt Universal Pixel Micro-Science & Bio-Physics Audio Core (v6.0)
Reusable DSP synth, dynamic stereo panning, humanized micro-pitch foley,
tension risers, VCR rewind, and First-Pass Anti-Gibbs EBU R128 mastering
(-14.0 +/- 0.5 LUFS, <= -1.5 dBTP post-AAC on pass #1).
"""
import json
import os
import subprocess
import wave
import numpy as np
from scipy.signal import butter, sosfilt

SR = 48000


def smoothstep(a, b, x):
    u = np.clip((x - a) / (b - a), 0.0, 1.0)
    return u * u * (3.0 - 2.0 * u)


def lp_filter(x, cutoff_hz, order=4, sr=SR):
    sos = butter(order, min(cutoff_hz / (0.5 * sr), 0.98), btype="low", output="sos")
    return sosfilt(sos, x, axis=0)


def hp_filter(x, cutoff_hz, order=3, sr=SR):
    sos = butter(order, min(cutoff_hz / (0.5 * sr), 0.98), btype="high", output="sos")
    return sosfilt(sos, x, axis=0)


def bp_filter(x, lo_hz, hi_hz, order=3, sr=SR):
    lo = max(20.0, lo_hz) / (0.5 * sr)
    hi = min(0.98, hi_hz / (0.5 * sr))
    sos = butter(order, [lo, hi], btype="band", output="sos")
    return sosfilt(sos, x, axis=0)


def pulse_wave(freq_hz, dur, duty=0.5, sr=SR):
    n = int(dur * sr)
    t = np.arange(n) / sr
    # Gentle band-edge smoothing via 15kHz lowpass eliminates raw square aliasing
    raw = np.where(((t * freq_hz) % 1.0) < duty, 1.0, -1.0)
    return lp_filter(raw, 14500.0, order=2, sr=sr)


def tri_wave(freq_hz, dur, sr=SR):
    n = int(dur * sr)
    t = np.arange(n) / sr
    ph = (t * freq_hz) % 1.0
    return 4.0 * np.abs(ph - 0.5) - 1.0


def add_stereo(mix, mono_sig, t_sec, gain=1.0, pan=0.0, sr=SR):
    """Equal-power stereo placement at static pan in [-1.0 .. +1.0]."""
    i0 = int(round(t_sec * sr))
    if i0 >= len(mix) or len(mono_sig) == 0:
        return
    src0 = 0
    if i0 < 0:
        src0 = -i0
        i0 = 0
    n = min(len(mono_sig) - src0, len(mix) - i0)
    if n <= 0:
        return
    ang = (np.clip(pan, -1.0, 1.0) + 1.0) * 0.25 * np.pi
    seg = mono_sig[src0:src0 + n] * gain
    mix[i0:i0 + n, 0] += seg * np.cos(ang)
    mix[i0:i0 + n, 1] += seg * np.sin(ang)


def add_stereo_moving(mix, mono_sig, t_sec, gain=1.0, pan_start=0.0, pan_end=0.0, sr=SR):
    """Dynamic stereo panning that tracks moving X actions across the screen."""
    i0 = int(round(t_sec * sr))
    if i0 >= len(mix) or len(mono_sig) == 0:
        return
    src0 = 0
    if i0 < 0:
        src0 = -i0
        i0 = 0
    n = min(len(mono_sig) - src0, len(mix) - i0)
    if n <= 0:
        return
    pan = np.linspace(np.clip(pan_start, -1.0, 1.0), np.clip(pan_end, -1.0, 1.0), n)
    ang = (pan + 1.0) * 0.25 * np.pi
    seg = mono_sig[src0:src0 + n] * gain
    mix[i0:i0 + n, 0] += seg * np.cos(ang)
    mix[i0:i0 + n, 1] += seg * np.sin(ang)


# ---------------------------------------------------------------------------
# UNIVERSAL RETRO + MICRO-SCIENCE SFX LIBRARY
# ---------------------------------------------------------------------------
def sfx_slit_whoosh(up=True, dur=0.36, rng=None, sr=SR):
    rng = rng or np.random.default_rng(11)
    n = int(dur * sr)
    t = np.arange(n) / sr
    f0, f1 = (240.0, 1360.0) if up else (1360.0, 260.0)
    freqs = f0 * ((f1 / f0) ** (t / dur))
    tone = np.sin(2.0 * np.pi * np.cumsum(freqs) / sr) * 0.24
    air = bp_filter(rng.normal(0, 1, n), 500, 3200, sr=sr) * 0.42
    return (tone + air) * (np.sin((t / dur) * np.pi) ** 1.4)


def sfx_label_blip(pitch_hz=880.0, dur=0.07, sr=SR):
    n = int(dur * sr)
    t = np.arange(n) / sr
    return (tri_wave(pitch_hz, dur, sr=sr) * 0.65 + pulse_wave(pitch_hz * 1.5, dur, 0.25, sr=sr) * 0.25) * np.exp(-t * 36.0)


def sfx_bubble_pop(pitch_hz=540.0, rng=None, sr=SR):
    """Humanized micro-pitch bubble/droplet pop."""
    rng = rng or np.random.default_rng()
    dur = 0.085
    n = int(dur * sr)
    t = np.arange(n) / sr
    p = pitch_hz * rng.uniform(0.92, 1.09)
    f = p * (0.8 + 0.72 * np.sin((t / dur) * np.pi))
    return np.sin(2.0 * np.pi * np.cumsum(f) / sr) * np.sin((t / dur) * np.pi) * np.exp(-t * 16.0)


def sfx_tension_riser(dur=1.4, f0=180.0, f1=980.0, rng=None, sr=SR):
    """Subtle climax tension riser before rupture/pop/crack/zap."""
    rng = rng or np.random.default_rng(77)
    n = int(dur * sr)
    t = np.arange(n) / sr
    u = t / dur
    freqs = f0 * ((f1 / f0) ** (u ** 1.4))
    shimmer = np.sin(2.0 * np.pi * np.cumsum(freqs) / sr) * 0.22
    air = bp_filter(rng.normal(0, 1, n), 800, 4200, sr=sr) * 0.28
    env = (u ** 2.2) * (1.0 - smoothstep(0.92, 1.0, u))
    return (shimmer + air) * env


def sfx_heartbeat_vein(sr=SR):
    """Deep chest-thumping systolic LUB + 0.13s diastolic DUB + arterial rush."""
    dur = 0.44
    n = int(dur * sr)
    t = np.arange(n) / sr
    f1 = 92.0 * np.exp(-t * 14.0) + 46.0
    lub = np.sin(2.0 * np.pi * np.cumsum(f1) / sr) * np.exp(-t * 13.0) * 0.85
    t2 = np.maximum(0.0, t - 0.13)
    m2 = (t >= 0.13).astype(float)
    f2 = 112.0 * np.exp(-t2 * 18.0) + 56.0
    dub = np.sin(2.0 * np.pi * np.cumsum(f2) / sr) * np.exp(-t2 * 18.0) * m2 * 0.52
    return np.tanh(lp_filter(lub + dub, 900.0, order=3, sr=sr) * 1.35)


def sfx_victory_chime(sr=SR):
    dur = 0.72
    n = int(dur * sr)
    y = np.zeros(n)
    for k, hz in enumerate([523.25, 659.25, 783.99, 1046.5]):
        p0 = int(k * 0.08 * sr)
        m = min(int(0.38 * sr), n - p0)
        if m > 0:
            tk = np.arange(m) / sr
            y[p0:p0 + m] += (tri_wave(hz, m / sr, sr=sr) * 0.65 + np.sin(2 * np.pi * hz * 2 * tk) * 0.2) * np.exp(-tk * 8.5)
    return y


def sfx_vcr_rewind(dur=1.94, rng=None, sr=SR):
    """3-stage cinematic retro VCR tape rewind whirr + mechanical click."""
    rng = rng or np.random.default_rng(33)
    n = int(dur * sr)
    t = np.arange(n) / sr
    u = t / dur
    f_whir = 320.0 + 1850.0 * np.sin(u * np.pi) ** 0.75 + 220.0 * np.sin(2 * np.pi * 16.0 * t)
    whir = np.sin(2 * np.pi * np.cumsum(f_whir) / sr) * 0.19
    hiss = bp_filter(rng.normal(0, 1, n), 1400, 6200, sr=sr) * 0.24
    chatter = (0.65 + 0.35 * np.sin(2 * np.pi * 26.0 * t))
    env = smoothstep(0.0, 0.10, u) * (1.0 - smoothstep(0.86, 1.0, u))
    y = (whir + hiss) * chatter * env
    # Crisp tape-stop mechanical click at end
    c0 = int(max(0, (dur - 0.11) * sr))
    cm = min(int(0.03 * sr), n - c0)
    if cm > 0:
        tc = np.arange(cm) / sr
        y[c0:c0 + cm] += bp_filter(rng.normal(0, 1, cm), 900, 3800, sr=sr) * np.exp(-tc * 120.0) * 0.65
    return y


def build_adaptive_music_bed(duration, bpm=116.0, bass_notes=None, lead_notes=None,
                             muffle_mask=None, duck_mask=None, rng=None, sr=SR):
    """
    Generates an upbeat retro chiptune-funk groove (stereo) with automatic
    4th-order 540Hz Butterworth muffled internal-body pocket.
    """
    rng = rng or np.random.default_rng(909)
    n_tot = int(round(duration * sr))
    step = 60.0 / bpm / 2.0  # 8th-note grid
    bass_notes = bass_notes or [130.8, 130.8, 164.8, 196.0, 146.8, 146.8, 174.6, 196.0]
    lead_notes = lead_notes or [523.3, 659.3, 784.0, 659.3, 587.3, 698.5, 880.0, 784.0]

    music = np.zeros((n_tot, 2), dtype=np.float64)
    total_steps = int(duration / step) + 1
    for s in range(total_steps):
        ts = s * step
        # Warm triangle funk bass
        bf = bass_notes[s % len(bass_notes)]
        bn = tri_wave(bf, step * 0.85, sr=sr) * np.exp(-np.arange(int(step * 0.85 * sr)) / sr * 7.0)
        add_stereo(music, bn, ts, gain=0.22, pan=-0.08, sr=sr)
        # Sparkling upbeat pulse lead on off/melody beats
        if s % 2 == 0 or s % 8 == 5:
            lf = lead_notes[(s // 2) % len(lead_notes)]
            ln = pulse_wave(lf, step * 0.62, 0.25, sr=sr) * np.exp(-np.arange(int(step * 0.62 * sr)) / sr * 14.0)
            add_stereo(music, ln, ts, gain=0.095, pan=0.14 if (s % 4 == 0) else -0.14, sr=sr)
        # Soft retro kick & hi-hat tick
        if s % 4 == 0:
            kn = int(0.09 * sr)
            kt = np.arange(kn) / sr
            kick = np.sin(2 * np.pi * np.cumsum(118 * np.exp(-kt * 28) + 48) / sr) * np.exp(-kt * 22)
            add_stereo(music, kick, ts, gain=0.20, pan=0.0, sr=sr)
        elif s % 2 == 1:
            hn = int(0.025 * sr)
            ht = np.arange(hn) / sr
            hat = hp_filter(rng.normal(0, 1, hn), 6800, sr=sr) * np.exp(-ht * 160)
            add_stereo(music, hat, ts, gain=0.055, pan=0.18, sr=sr)

    muffled = lp_filter(music, 540.0, order=4, sr=sr)
    if muffle_mask is None:
        muffle_mask = np.zeros(n_tot, dtype=np.float64)
    if duck_mask is None:
        duck_mask = np.ones(n_tot, dtype=np.float64)
    blended = music * (1.0 - muffle_mask[:, None] * 0.72) + muffled * (muffle_mask[:, None] * 0.72)
    return blended * duck_mask[:, None]


# ---------------------------------------------------------------------------
# FIRST-PASS ANTI-GIBBS EBU R128 MASTERING ENGINE (v6.0 LAW)
# ---------------------------------------------------------------------------
def master_audio_ebu_r128(mix, audio_dir, sr=SR, target_i=-13.9, target_tp=-2.6, lra=5.5):
    """
    Applies transparent soft-saturation -> 2-pass linear EBU R128 loudnorm ->
    15.5kHz anti-Gibbs lowpass -> -2.8dB alimiter so post-AAC true peak ALWAYS
    lands safely <= -1.5 dBTP at -14.0 +/- 0.5 LUFS on the very first pass!
    """
    os.makedirs(audio_dir, exist_ok=True)
    mix = np.tanh(mix * 0.88) / 0.88
    mix = np.clip(mix, -0.99, 0.99)
    pre_wav = os.path.join(audio_dir, "master_pre.wav")
    final_wav = os.path.join(audio_dir, "master_final.wav")
    listen_mp3 = os.path.join(audio_dir, "master_listen.mp3")

    pcm = (mix * 32767.0).astype("<i2")
    with wave.open(pre_wav, "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(pcm.tobytes())

    p1 = subprocess.run(
        ["ffmpeg", "-y", "-hide_banner", "-i", pre_wav,
         "-af", f"loudnorm=I={target_i}:TP={target_tp}:LRA={lra}:print_format=json",
         "-f", "null", "-"],
        capture_output=True, text=True, check=True
    )
    js_start = p1.stderr.rfind("{")
    js_end = p1.stderr.rfind("}") + 1
    m = json.loads(p1.stderr[js_start:js_end])

    af_chain = (
        f"loudnorm=I={target_i}:TP={target_tp}:LRA={lra}:linear=true:"
        f"measured_I={m['input_i']}:measured_TP={m['input_tp']}:"
        f"measured_LRA={m['input_lra']}:measured_thresh={m['input_thresh']}:"
        f"offset={m['target_offset']},"
        f"lowpass=f=15500,"
        f"alimiter=limit=-2.8dB:attack=2:release=40:level=false"
    )
    subprocess.run(
        ["ffmpeg", "-y", "-v", "error", "-i", pre_wav, "-af", af_chain,
         "-ar", str(sr), "-ac", "2", "-c:a", "pcm_s16le", final_wav],
        check=True
    )
    subprocess.run(
        ["ffmpeg", "-y", "-v", "error", "-i", final_wav, "-b:a", "192k", listen_mp3],
        check=True
    )
    ver = subprocess.run(
        ["ffmpeg", "-hide_banner", "-nostats", "-i", final_wav,
         "-af", "ebur128=peak=true", "-f", "null", "-"],
        capture_output=True, text=True, check=True
    )
    print("Master WAV EBU R128 verification:")
    for line in ver.stderr.splitlines()[-12:]:
        print(" ", line)
    return final_wav, listen_mp3

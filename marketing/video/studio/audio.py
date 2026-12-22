#!/usr/bin/env python3
"""Studio audio generator for iFizBox promo videos.

Generates a warm, modern indie-tech music bed (Rhodes-style electric piano chords,
warm bass, soft tight drums, delicate pluck arp, stereo reverb) plus timed
tactile UI SFX cues (tap, switch, whoosh, success, badge) and encodes to AAC/WAV.

Usage:
  python3 audio.py --duration 26.5 --style upbeat --cues cues.json --out track.m4a
"""
from __future__ import annotations

import argparse
import json
import math
import subprocess
import tempfile
import wave
from pathlib import Path

import numpy as np
from scipy.signal import butter, lfilter, sosfilt

SR = 48000


def midi_to_hz(m: float) -> float:
    return 440.0 * (2.0 ** ((m - 69.0) / 12.0))


def lowpass(x: np.ndarray, cutoff: float, order: int = 3) -> np.ndarray:
    cutoff = max(40.0, min(cutoff, SR * 0.45))
    sos = butter(order, cutoff / (SR * 0.5), btype="low", output="sos")
    return sosfilt(sos, x)


def highpass(x: np.ndarray, cutoff: float, order: int = 2) -> np.ndarray:
    cutoff = max(20.0, min(cutoff, SR * 0.45))
    sos = butter(order, cutoff / (SR * 0.5), btype="high", output="sos")
    return sosfilt(sos, x)


def bandpass(x: np.ndarray, lo: float, hi: float, order: int = 2) -> np.ndarray:
    lo = max(20.0, min(lo, SR * 0.42))
    hi = max(lo + 40.0, min(hi, SR * 0.46))
    sos = butter(order, [lo / (SR * 0.5), hi / (SR * 0.5)], btype="band", output="sos")
    return sosfilt(sos, x)


def add_stereo(buf: np.ndarray, sig_l: np.ndarray, sig_r: np.ndarray, start_s: float, gain: float = 1.0) -> None:
    i0 = int(round(start_s * SR))
    if i0 >= len(buf):
        return
    src_off = 0
    if i0 < 0:
        src_off = -i0
        i0 = 0
    n = min(len(sig_l) - src_off, len(buf) - i0)
    if n <= 0:
        return
    buf[i0 : i0 + n, 0] += sig_l[src_off : src_off + n] * gain
    buf[i0 : i0 + n, 1] += sig_r[src_off : src_off + n] * gain


def synth_rhodes(note: float, dur: float, vel: float = 0.7) -> tuple[np.ndarray, np.ndarray]:
    """Warm Rhodes-like electric piano note with subtle tine sparkle & stereo width."""
    n = int((dur + 0.6) * SR)
    t = np.arange(n, dtype=np.float64) / SR
    f = midi_to_hz(note)
    # Slight stereo detune for warmth
    f_l = f * 0.9994
    f_r = f * 1.0006

    def voice(freq: float) -> np.ndarray:
        env = (1.0 - np.exp(-t / 0.006)) * np.exp(-t / max(0.45, dur * 0.95))
        tine_env = np.exp(-t / 0.055)
        body = (
            1.00 * np.sin(2 * np.pi * freq * t)
            + 0.30 * np.sin(2 * np.pi * 2 * freq * t) * np.exp(-t / 0.8)
            + 0.10 * np.sin(2 * np.pi * 3 * freq * t) * np.exp(-t / 0.35)
        )
        tine = 0.16 * np.sin(2 * np.pi * 7.0 * freq * t + 0.3) * tine_env
        trem = 1.0 + 0.06 * np.sin(2 * np.pi * 4.2 * t)
        # Release tail after dur
        rel = np.ones_like(t)
        idx = int(dur * SR)
        if idx < n:
            tr = t[idx:] - dur
            rel[idx:] = np.exp(-tr / 0.18)
        sig = (body * env + tine) * trem * rel * vel
        return lowpass(sig, 3600.0, order=2)

    return voice(f_l), voice(f_r)


def synth_pluck(note: float, dur: float, vel: float = 0.5) -> np.ndarray:
    """Clean glassy marimba/pluck synth for gentle melodic motion."""
    n = int((dur + 0.35) * SR)
    t = np.arange(n, dtype=np.float64) / SR
    f = midi_to_hz(note)
    env = (1.0 - np.exp(-t / 0.0025)) * np.exp(-t / 0.18)
    sig = (
        0.90 * np.sin(2 * np.pi * f * t)
        + 0.32 * np.sin(2 * np.pi * 2 * f * t) * np.exp(-t / 0.08)
        + 0.12 * np.sin(2 * np.pi * 4 * f * t) * np.exp(-t / 0.03)
    ) * env * vel
    return lowpass(sig, 5200.0, order=2)


def synth_bass(note: float, dur: float, vel: float = 0.7) -> np.ndarray:
    """Smooth round sub/warm bass."""
    n = int((dur + 0.15) * SR)
    t = np.arange(n, dtype=np.float64) / SR
    f = midi_to_hz(note)
    env = (1.0 - np.exp(-t / 0.012)) * np.exp(-t / max(0.35, dur * 1.4))
    rel = np.ones_like(t)
    idx = int(dur * SR)
    if idx < n:
        rel[idx:] = np.exp(-(t[idx:] - dur) / 0.045)
    sig = (0.85 * np.sin(2 * np.pi * f * t) + 0.28 * np.sin(2 * np.pi * 2 * f * t)) * env * rel * vel
    return lowpass(sig, 420.0, order=2)


def synth_kick() -> np.ndarray:
    """Warm, tight modern electronic kick."""
    n = int(0.24 * SR)
    t = np.arange(n, dtype=np.float64) / SR
    freq = 48.0 + 115.0 * np.exp(-t / 0.022)
    phase = 2 * np.pi * np.cumsum(freq) / SR
    env = (1.0 - np.exp(-t / 0.0015)) * np.exp(-t / 0.085)
    click = np.exp(-t / 0.004) * np.sin(2 * np.pi * 1600.0 * t) * 0.15
    return np.tanh((np.sin(phase) * env + click) * 1.25) * 0.75


def synth_rim(rng: np.random.Generator) -> np.ndarray:
    """Crisp soft rimshot / finger-snap snare."""
    n = int(0.14 * SR)
    t = np.arange(n, dtype=np.float64) / SR
    noise = rng.standard_normal(n)
    body = np.sin(2 * np.pi * 410.0 * t) * np.exp(-t / 0.018) * 0.45
    snap = bandpass(noise, 1400.0, 5800.0) * np.exp(-t / 0.032) * 0.55
    return (body + snap) * 0.65


def synth_hat(rng: np.random.Generator, open_hat: bool = False) -> np.ndarray:
    dur = 0.12 if open_hat else 0.045
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    noise = rng.standard_normal(n)
    decay = 0.038 if open_hat else 0.011
    return highpass(noise, 7200.0, order=3) * np.exp(-t / decay) * 0.24


def simple_stereo_reverb(x: np.ndarray, mix: float = 0.22) -> np.ndarray:
    """Lightweight multi-tap stereo diffuser so chords & plucks breathe nicely."""
    out = x.copy()
    taps_l = [(0.029, 0.34), (0.061, 0.26), (0.107, 0.19), (0.173, 0.13), (0.247, 0.08)]
    taps_r = [(0.037, 0.34), (0.071, 0.26), (0.119, 0.19), (0.189, 0.13), (0.263, 0.08)]
    wet = np.zeros_like(x)
    for d, g in taps_l:
        s = int(d * SR)
        if s < len(x):
            wet[s:, 0] += x[:-s, 0] * g + x[:-s, 1] * (g * 0.35)
    for d, g in taps_r:
        s = int(d * SR)
        if s < len(x):
            wet[s:, 1] += x[:-s, 1] * g + x[:-s, 0] * (g * 0.35)
    wet[:, 0] = lowpass(highpass(wet[:, 0], 180.0), 4800.0)
    wet[:, 1] = lowpass(highpass(wet[:, 1], 180.0), 4800.0)
    return out * (1.0 - mix * 0.35) + wet * mix


# ---- Tactile UI SFX -------------------------------------------------------------------------

def sfx_tap(rng: np.random.Generator) -> tuple[np.ndarray, np.ndarray]:
    """Subtle, crisp iOS-style tactile glass tap."""
    n = int(0.045 * SR)
    t = np.arange(n, dtype=np.float64) / SR
    tick = np.sin(2 * np.pi * (1450.0 - 650.0 * t / 0.02) * t) * np.exp(-t / 0.0045)
    body = np.sin(2 * np.pi * 520.0 * t) * np.exp(-t / 0.009) * 0.45
    air = bandpass(rng.standard_normal(n), 2400.0, 6800.0) * np.exp(-t / 0.003) * 0.22
    s = (tick * 0.65 + body + air) * 0.52
    return s, s * 0.96


def sfx_switch(rng: np.random.Generator, pitch: float = 1.0) -> tuple[np.ndarray, np.ndarray]:
    """Sleek two-tone tactile pop for theme/era flips."""
    n = int(0.095 * SR)
    t = np.arange(n, dtype=np.float64) / SR
    f1 = 680.0 * pitch
    f2 = 1040.0 * pitch
    p1 = np.sin(2 * np.pi * f1 * t) * np.exp(-t / 0.014) * 0.55
    t2 = np.maximum(0.0, t - 0.018)
    p2 = (t >= 0.018) * np.sin(2 * np.pi * f2 * t2) * np.exp(-t2 / 0.024) * 0.60
    air = bandpass(rng.standard_normal(n), 2800.0, 7500.0) * np.exp(-t / 0.005) * 0.16
    s = (p1 + p2 + air) * 0.52
    return s * 0.95, s


def sfx_whoosh(rng: np.random.Generator) -> tuple[np.ndarray, np.ndarray]:
    """Soft airy push transition whoosh."""
    n = int(0.24 * SR)
    t = np.arange(n, dtype=np.float64) / SR
    env = np.sin(np.pi * t / 0.24) ** 1.6
    noise = rng.standard_normal(n)
    w_l = bandpass(noise, 550.0, 2600.0) * env * 0.24
    w_r = bandpass(rng.standard_normal(n), 650.0, 2900.0) * env * 0.24
    return w_l, w_r


def sfx_success() -> tuple[np.ndarray, np.ndarray]:
    """Warm glassy 3-note chime (C6-E6-G6) for install complete / end card."""
    notes = [(84, 0.00), (88, 0.065), (91, 0.13)]
    n = int(0.75 * SR)
    l = np.zeros(n, dtype=np.float64)
    r = np.zeros(n, dtype=np.float64)
    for m, off in notes:
        p = synth_pluck(m, 0.45, vel=0.55)
        i0 = int(off * SR)
        ln = min(len(p), n - i0)
        l[i0 : i0 + ln] += p[:ln] * 0.95
        r[i0 : i0 + ln] += p[:ln] * 1.0
    return l * 0.65, r * 0.65


def sfx_badge() -> tuple[np.ndarray, np.ndarray]:
    """Subtle bright micro-pop for caption/callout beats."""
    n = int(0.06 * SR)
    t = np.arange(n, dtype=np.float64) / SR
    f = 820.0 + 420.0 * (1.0 - np.exp(-t / 0.012))
    phase = 2 * np.pi * np.cumsum(f) / SR
    s = np.sin(phase) * (1.0 - np.exp(-t / 0.002)) * np.exp(-t / 0.016) * 0.30
    return s, s


def build_music_bed(duration: float, style: str = "upbeat", seed: int = 42) -> np.ndarray:
    rng = np.random.default_rng(seed)
    n = int(math.ceil(duration * SR))
    chords_buf = np.zeros((n, 2), dtype=np.float64)
    drums_buf = np.zeros((n, 2), dtype=np.float64)
    bass_buf = np.zeros((n, 2), dtype=np.float64)

    if style == "showcase":
        bpm = 104.0
        # Uplifting modern Fmaj9 -> G13 -> Em9 -> Am9
        prog = [
            (41, [53, 57, 60, 64, 67]),  # Fmaj9
            (43, [55, 59, 62, 64, 69]),  # G13
            (40, [52, 55, 59, 62, 66]),  # Em9
            (45, [57, 60, 64, 67, 71]),  # Am9
        ]
        arp = [72, 76, 79, 76, 74, 79, 81, 79]
    else:
        bpm = 112.0
        # Crisp bright Cmaj9 -> Am9 -> Fmaj9 -> G6/9
        prog = [
            (48, [60, 64, 67, 71, 74]),  # Cmaj9
            (45, [57, 60, 64, 67, 71]),  # Am9
            (41, [53, 57, 60, 64, 67]),  # Fmaj9
            (43, [55, 59, 62, 64, 69]),  # G6/9
        ]
        arp = [76, 79, 83, 79, 74, 79, 81, 76]

    beat = 60.0 / bpm
    bar = beat * 4.0
    kick = synth_kick()
    rim = synth_rim(rng)
    hat_c = synth_hat(rng, False)
    hat_o = synth_hat(rng, True)

    outro_start = max(0.0, duration - 2.3)
    bar_idx = 0
    while bar_idx * bar < outro_start + 0.15:
        t0 = bar_idx * bar
        root, voicing = prog[bar_idx % len(prog)]
        is_final = (t0 + bar) >= outro_start

        # Warm electric piano pad on beat 1, plus gentle syncopated stab on beat 3.5
        chord_dur = (duration - t0 - 0.15) if is_final else (bar * 0.96)
        for j, note in enumerate(voicing):
            vl, vr = synth_rhodes(note, max(0.6, chord_dur), vel=0.14)
            strum = j * 0.012
            add_stereo(chords_buf, vl, vr, t0 + strum, gain=1.0)
        if not is_final:
            for j, note in enumerate(voicing[1:]):
                vl, vr = synth_rhodes(note, beat * 0.7, vel=0.075)
                add_stereo(chords_buf, vl, vr, t0 + beat * 2.5 + j * 0.008, gain=1.0)

        # Bass (beats 1 and 2.5)
        b1 = synth_bass(root, beat * (3.2 if is_final else 2.2), vel=0.34)
        add_stereo(bass_buf, b1, b1, t0, gain=1.0)
        if not is_final:
            b2 = synth_bass(root + (7 if bar_idx % 2 == 1 else 0), beat * 1.2, vel=0.25)
            add_stereo(bass_buf, b2, b2, t0 + beat * 2.5, gain=1.0)

        # Pluck motif (enter immediately lightly, fuller from bar 1)
        if not is_final:
            step = beat * 0.5
            for k in range(8):
                if k in (0, 2, 3, 5, 6):
                    note = arp[k] + (0 if bar_idx % 4 < 2 else -2)
                    p = synth_pluck(note, 0.25, vel=0.11 if bar_idx == 0 else 0.15)
                    pan = 0.5 + 0.28 * math.sin(k * 1.1)
                    add_stereo(chords_buf, p * (1.0 - pan * 0.4), p * (0.6 + pan * 0.4), t0 + k * step, gain=1.0)

        # Drums (stop cleanly before the final end-card chord)
        if not is_final:
            for b_off, g in [(0.0, 0.70), (1.5, 0.42), (2.0, 0.62), (3.25, 0.34)]:
                add_stereo(drums_buf, kick, kick, t0 + b_off * beat, gain=g)
            for b_off, g in [(1.0, 0.52), (3.0, 0.55)]:
                add_stereo(drums_buf, rim, rim, t0 + b_off * beat, gain=g)
            for sixteenth in range(16):
                if sixteenth % 2 == 0 or sixteenth in (7, 15):
                    h = hat_o if sixteenth == 14 else hat_c
                    g = 0.30 if sixteenth % 4 == 2 else 0.18
                    pan_l = 0.85 if sixteenth % 2 == 0 else 1.0
                    pan_r = 1.0 if sixteenth % 2 == 0 else 0.85
                    add_stereo(drums_buf, h * pan_l, h * pan_r, t0 + sixteenth * (beat / 4.0), gain=g)

        bar_idx += 1

    # Subtle sidechain-like breathing on chords when kicks hit
    chords_wet = simple_stereo_reverb(chords_buf, mix=0.26)
    mix = chords_wet * 0.92 + bass_buf * 0.88 + drums_buf * 0.72

    # Gentle fade-in (0.18s) and smooth tail fade-out (1.2s)
    fi = min(n, int(0.18 * SR))
    if fi > 0:
        mix[:fi] *= np.linspace(0.0, 1.0, fi)[:, None]
    fo = min(n, int(1.25 * SR))
    if fo > 0:
        mix[-fo:] *= np.linspace(1.0, 0.0, fo)[:, None] ** 1.4

    return mix


def render_audio(duration: float, style: str, cues: list[dict], out_path: Path, music_gain: float = 0.68, seed: int = 42) -> None:
    rng = np.random.default_rng(seed + 101)
    mix = build_music_bed(duration, style=style, seed=seed) * music_gain

    sfx_buf = np.zeros_like(mix)
    tap_s = sfx_tap(rng)
    whoosh_s = sfx_whoosh(rng)
    success_s = sfx_success()
    badge_s = sfx_badge()

    for idx, c in enumerate(cues):
        t = float(c["t"])
        kind = c.get("kind", "tap")
        gain = float(c.get("gain", 1.0))
        if kind == "tap":
            add_stereo(sfx_buf, tap_s[0], tap_s[1], t, gain=0.95 * gain)
        elif kind == "switch":
            pitch = float(c.get("pitch", 1.0 + 0.06 * (idx % 4)))
            sw = sfx_switch(rng, pitch=pitch)
            add_stereo(sfx_buf, sw[0], sw[1], t, gain=1.0 * gain)
        elif kind == "whoosh":
            add_stereo(sfx_buf, whoosh_s[0], whoosh_s[1], t, gain=0.85 * gain)
        elif kind == "success":
            add_stereo(sfx_buf, success_s[0], success_s[1], t, gain=0.90 * gain)
        elif kind == "badge":
            add_stereo(sfx_buf, badge_s[0], badge_s[1], t, gain=0.75 * gain)

    total = mix + sfx_buf
    # Soft master limiter + normalize to -1.5 dBFS peak
    total = np.tanh(total * 1.15)
    peak = float(np.max(np.abs(total))) or 1.0
    target_peak = 10 ** (-1.5 / 20.0)
    if peak > 0.05:
        total = total * min(target_peak / peak, 1.35)

    pcm = np.clip(total * 32767.0, -32768, 32767).astype(np.int16)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    if out_path.suffix.lower() == ".wav":
        with wave.open(str(out_path), "wb") as wf:
            wf.setnchannels(2)
            wf.setsampwidth(2)
            wf.setframerate(SR)
            wf.writeframes(pcm.tobytes())
        return

    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tf:
        wav_path = Path(tf.name)
    try:
        with wave.open(str(wav_path), "wb") as wf:
            wf.setnchannels(2)
            wf.setsampwidth(2)
            wf.setframerate(SR)
            wf.writeframes(pcm.tobytes())
        subprocess.run(
            ["ffmpeg", "-y", "-loglevel", "error", "-i", str(wav_path), "-c:a", "aac", "-b:a", "192k", "-ar", str(SR), str(out_path)],
            check=True,
        )
    finally:
        wav_path.unlink(missing_ok=True)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--duration", type=float, required=True)
    ap.add_argument("--style", default="upbeat", choices=["upbeat", "showcase"])
    ap.add_argument("--cues", type=Path, default=None)
    ap.add_argument("--music-gain", type=float, default=0.68)
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--out", type=Path, required=True)
    args = ap.parse_args()
    cues = json.loads(args.cues.read_text()) if args.cues and args.cues.exists() else []
    render_audio(args.duration, args.style, cues, args.out, music_gain=args.music_gain, seed=args.seed)
    print(f"wrote {args.out} ({args.duration:.2f}s, {len(cues)} cues)")


if __name__ == "__main__":
    main()

"""CariFoto 9:16 Reels — Two-resolution score + foley + user's own uploaded Indonesian voiceover (assets/user_voice.wav)."""
import os
import sys
import json
import numpy as np
import soundfile as sf
import soxr

LIB = os.environ.get('LIB', r'C:\Users\JONAS\lemo-opuscar')
sys.path.insert(0, LIB)

from core.audio.sfx import SR, bp, lp, hp, noise, add, compress, limit, click as sclick
from core.audio import sampler as S

HERE = os.path.dirname(os.path.abspath(__file__))
EVJ = json.load(open(os.path.join(HERE, 'events.json'), encoding='utf-8'))
E = EVJ['ev']
DUR = float(EVJ['dur'])

rng = np.random.default_rng(42)
S.seed(42)
NS = int((DUR + 1.0) * SR)
B = 0.500  # 120 BPM


def tt(d):
    return np.arange(int(round(d * SR))) / SR


def db(x):
    return 10 ** (x / 20.0)


def all_(tp):
    return [e for e in E if e['type'] == tp]


def first(tp, default=0.0):
    return next((e['t'] for e in E if e['type'] == tp), default)


def hz(n):
    return S.hz(n)


def pulse(f, d, duty=0.25, vol=1.0, att=0.003, rel=0.045, slide=None, vib=0.0):
    t = tt(d)
    if len(t) == 0:
        return np.zeros(0, np.float32)
    fr = np.full(len(t), float(f)) if slide is None else f * (slide ** (t / d))
    if vib:
        fr = fr * (1.0 + vib * np.sin(2 * np.pi * 6.0 * t))
    ph = np.cumsum(fr) / SR
    x = np.zeros(len(t))
    for k in range(1, 20):
        fk = fr * k
        m = fk < 15000
        x += m * (np.sin(np.pi * k * duty) / k) * np.cos(2 * np.pi * k * (ph - duty / 2))
    env = np.minimum(1.0, t / att) * np.minimum(1.0, (d - t) / rel).clip(0)
    return (x * env * vol * 0.45).astype(np.float32)


def crush(x, bits=5):
    q = 2 ** bits
    return (np.round(x * q) / q).astype(np.float32)


def nz(d, lo, hi, vol=1.0, tau=None):
    x = bp(rng.standard_normal(int(round(d * SR))), lo, hi) * vol
    if tau:
        x *= np.exp(-tt(d)[:len(x)] / tau)
    return x.astype(np.float32)


T_FREEZE = first('freeze', 7.75)
T_HIT = first('hit', 8.78)
T_RISER = first('riser', 47.55)
T_REVEAL = first('reveal', 49.06)
T_DETAIL = 53.05
T_END = 81.45
T_FINAL = first('final', 85.75)
WIPES = [e['t'] for e in all_('wipe')]

band = np.zeros((NS, 2), np.float32)
chip = np.zeros((NS, 2), np.float32)
EVN = []


def N(t, inst, p, d, v, pan=0.0):
    if 0 <= t < DUR:
        EVN.append((t, inst, p, d, v, pan))


PROG = [
    ('F2', ['F3', 'A3', 'C4', 'E4']),
    ('G2', ['G3', 'B3', 'D4', 'E4']),
    ('E2', ['E3', 'G3', 'B3', 'D4']),
    ('A2', ['G3', 'C4', 'E4', 'B4']),
]


def chord_at(t):
    idx = int(np.floor((t - T_HIT) / (4 * B) + 1e-6))
    return PROG[idx % len(PROG)]


# Intro Hook (0.50 .. 7.65): muted bass + guitar pulse + confused 8-bit motif
for k, t in enumerate(np.arange(0.5, T_FREEZE - 0.15, B)):
    N(t, 'jazz_bass', 'A2' if k % 2 == 0 else 'E2', 0.22, 0.48, 0.0)
    N(t + B * 0.5, 'drum_kit', 'hi_hat_closed', 0.08, 0.20, 0.25)
    if k % 2 == 1:
        N(t, 'electric_guitar', 'C4', 0.25, 0.28, -0.3)

for k, p in enumerate(['E5', 'D5', 'B4', 'C5', 'E5']):
    add(chip, pulse(hz(p), 0.13, 0.25, 0.17, slide=0.92), 1.4 + k * 1.15, 1.0, -0.25)


# Main Groove (8.78 .. 81.45)
def add_groove(t0, t1):
    n0 = int(np.ceil(t0 / B))
    n1 = int(np.floor(t1 / B))
    for n in range(n0, n1):
        t = n * B
        if 52.85 <= t < 53.30:
            continue
        bi = (n - int(round(T_HIT / B))) % 4
        root, ch = chord_at(t + 1e-3)
        in_filter = 42.5 <= t < T_REVEAL - 0.15
        in_spot = T_DETAIL <= t < 57.40

        if in_spot:
            if bi == 0:
                for j, p in enumerate(ch):
                    N(t + j * 0.03, 'vibraphone', p, 1.8, 0.36, (j - 1.5) * 0.18)
            continue

        if not in_filter:
            if bi in (0, 2):
                N(t, 'drum_kit', 'kick_drum_left', 0.3, 0.70, 0.0)
            if bi == 2:
                N(t + B * 0.5, 'drum_kit', 'kick_drum_left', 0.25, 0.44, 0.0)
            if bi in (1, 3):
                N(t, 'claps', None, 0.25, 0.42, 0.08)
                N(t, 'drum_kit', 'snare_2', 0.25, 0.26, -0.05)
        for h in (0.0, 0.5):
            N(t + h * B, 'drum_kit', 'hi_hat_closed', 0.09, 0.25 if h == 0 else 0.16, 0.28)
        if t >= 18.0 and not in_filter:
            for q in (0.25, 0.75):
                N(t + q * B, 'shaker', None, 0.10, 0.17, -0.32)

        N(t, 'jazz_bass', root, 0.26, 0.56, 0.0)
        if not in_filter:
            N(t + B * 0.5, 'jazz_bass', root if bi != 3 else S.name(S.midi(root) + 7), 0.20, 0.36, 0.0)

        if bi == 0:
            for p in ch:
                N(t, 'upright', p, 1.5, 0.36, -0.18)
                N(t, 'electric_guitar', p, 0.45, 0.20, 0.28)
        elif not in_filter and bi == 2:
            for p in ch[1:]:
                N(t + B * 0.5, 'upright', p, 0.22, 0.24, -0.18)


add_groove(T_HIT + 0.15, T_END)

for w in WIPES:
    for k, tm in enumerate(['tom_1', 'tom_2', 'tom_3', 'tom_4']):
        N(w - 0.45 + k * 0.11, 'drum_kit', tm, 0.25, 0.40 + 0.08 * k, (k - 1.5) * 0.28)
    N(w + 0.35, 'drum_kit', 'crash_left', 1.8, 0.42, -0.2)

for k in range(8):
    tk = T_RISER + k * ((T_REVEAL - 0.12 - T_RISER) / 8)
    N(tk, 'drum_kit', 'snare_1', 0.15, 0.22 + 0.40 * (k / 8), 0.1)
    arp_p = ['C5', 'D5', 'E5', 'G5', 'A5', 'C6', 'D6', 'G6'][k]
    add(chip, pulse(hz(arp_p), 0.10, 0.25, 0.18), tk, 1.0, (k % 2 - 0.5) * 0.3)

N(T_REVEAL - 0.04, 'drum_kit', 'crash_right', 2.4, 0.62, 0.15)
N(T_REVEAL - 0.04, 'drum_kit', 'kick_drum_left', 0.35, 0.80, 0.0)
for j, p in enumerate(['F3', 'C4', 'A4', 'E5', 'G5']):
    N(T_REVEAL - 0.04 + j * 0.02, 'upright', p, 1.8, 0.44, -0.15)

# Ending 9:16 Logo + Slogan (81.45 .. 90.00)
N(T_END + 0.35, 'drum_kit', 'crash_left', 2.6, 0.48, -0.15)
N(T_END + 0.35, 'jazz_bass', 'C2', 2.6, 0.50, 0.0)
for j, p in enumerate(['C3', 'G3', 'B3', 'D4', 'E4']):
    N(T_END + 0.35 + j * 0.04, 'upright', p, 3.8, 0.42, -0.1 + j * 0.06)
    N(T_END + 0.35 + j * 0.04, 'vibraphone', p, 4.0, 0.32, 0.12)

for j, p in enumerate(['C5', 'E5', 'G5', 'B5', 'C6', 'E6']):
    t_g = T_END + 0.50 + j * 0.125
    N(t_g, 'glockenspiel', p, 1.6, 0.36, 0.25)
    add(chip, pulse(hz(p), 0.14, 0.25, 0.18), t_g, 1.0, 0.18)

N(T_FINAL, 'jazz_bass', 'C2', 4.0, 0.52, 0.0)
for j, p in enumerate(['C3', 'G3', 'D4', 'E4', 'G4']):
    N(T_FINAL + j * 0.03, 'upright', p, 4.2, 0.46, -0.12)
    N(T_FINAL + j * 0.03, 'vibraphone', p, 4.2, 0.36, 0.15)
for j, p in enumerate(['G5', 'C6', 'E6', 'G6']):
    add(chip, pulse(hz(p), 0.28, 0.25, 0.20), T_FINAL + 0.3 + j * 0.14, 1.0, 0.1)
    N(T_FINAL + 0.3 + j * 0.14, 'glockenspiel', p, 2.2, 0.42, 0.2)

bandmix = S.render(EVN, dur=DUR + 0.8)
band[:min(NS, len(bandmix))] += bandmix[:NS]

THEME = [('C6', 0, 0.5), ('E6', 0.5, 0.5), ('G6', 1.0, 0.5), ('E6', 1.5, 0.5), ('C6', 2.0, 1.0)]
for t0_theme in (T_HIT + 0.18, T_REVEAL + 0.12):
    for p, off, d in THEME:
        ts = t0_theme + off * B / 2
        add(chip, pulse(hz(p), d * B / 2 * 0.85, 0.25, 0.18), ts, 1.0, 0.15)
        add(band, S.note('glockenspiel', p, d * B / 2, 0.38), ts, 0.42, 0.15)

music = S.room(band + chip, size=0.35, mix=0.12)


def silence_window(buf, a, b, fade=0.04):
    ia, ib = int(a * SR), int(b * SR)
    nf = int(fade * SR)
    if ia > nf:
        buf[ia - nf:ia] *= np.linspace(1.0, 0.0, nf)[:, None]
    buf[ia:ib] = 0.0
    if ib + nf < len(buf):
        buf[ib:ib + nf] *= np.linspace(0.0, 1.0, nf)[:, None]


# Silence #1 preserves the user's natural laugh pause right before "Tenang!"
silence_window(music, 7.68, 8.74)
silence_window(music, 52.85, 53.30)

nf_end = int(0.8 * SR)
music[int(DUR * SR) - nf_end:int(DUR * SR)] *= np.linspace(1.0, 0.0, nf_end)[:, None]

# ═════════ Foley
fx = np.zeros((NS, 2), np.float32)

def pop_sfx(v=0.42, f0=540, f1=980):
    t = tt(0.11)
    f = f0 * (f1 / f0) ** np.minimum(1.0, t / 0.05)
    return (np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.032) * v).astype(np.float32)

def tick_sfx(v=0.32, f=2600):
    t = tt(0.05)
    return (np.sin(2 * np.pi * f * t) * np.exp(-t / 0.008) * v + nz(0.05, 3000, 8000, 0.12 * v, 0.004)[:len(t)]).astype(np.float32)

def boom_sfx(v=0.58, f0=92, d=0.55):
    t = tt(d)
    f = f0 * np.exp(-t * 2.4) + 36
    return (np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.25) * v * 0.45).astype(np.float32)

def swish_sfx(d=0.36, v=0.30, lo=400, hi=3800):
    x = rng.standard_normal(int(round(d * SR)))
    t = tt(d)[:len(x)]
    e = np.sin(np.pi * t / d) ** 2
    return (bp(x, lo, hi) * e * v).astype(np.float32)

for e in E:
    t0, tp = e['t'], e['type']
    if tp == 'click':
        add(fx, sclick(1.0, 0.72), t0, 0.40, 0.08)
    elif tp == 'pop':
        add(fx, pop_sfx(0.30, 520 + e.get('p', 0) * 40, 960 + e.get('p', 0) * 50), t0, 1.0, 0.0)
    elif tp == 'tick':
        add(fx, tick_sfx(0.26, 2800), t0, 1.0, 0.12)
    elif tp == 'freeze':
        add(fx, pop_sfx(0.22, 900, 260), t0 - 0.05, 1.0, 0.0)
    elif tp == 'hit':
        add(fx, boom_sfx(0.55, 110, 0.5), t0, 1.0, 0.0)
    elif tp == 'morph':
        for k in range(14):
            add(fx, pulse(rng.uniform(900, 2400), 0.035, 0.125, 0.08), t0 + k * 0.028, 1.0, rng.uniform(-0.5, 0.5))
    elif tp == 'sparkle':
        for k, p in enumerate(['C6', 'E6', 'G6', 'C7']):
            add(fx, S.note('glockenspiel', p, 0.6, 0.4), t0 + k * 0.055, 0.42, 0.2)
    elif tp in ('wipe', 'pane', 'whoosh'):
        add(fx, swish_sfx(0.38, 0.28, 350, 3400), max(0.0, t0 - 0.06), 1.0, 0.15)
    elif tp == 'riser':
        rs = hp(noise(1.4), 1100) * np.linspace(0, 1, int(1.4 * SR)) ** 2.2 * 0.09
        add(fx, rs.astype(np.float32), t0, 1.0, 0.0)
    elif tp == 'reveal':
        add(fx, boom_sfx(0.62, 100, 0.6), t0, 1.0, 0.0)
    elif tp == 'shutter':
        add(fx, sclick(1.4, 0.85), t0, 0.52, 0.2)
        add(fx, nz(0.06, 1600, 8000, 0.22, 0.018), t0 + 0.015, 1.0, 0.2)
    elif tp == 'chime':
        p = ['G5', 'A5', 'C6'][e.get('i', 0) % 3]
        add(fx, S.note('glockenspiel', p, 0.7, 0.42), t0, 0.52, 0.25)
    elif tp == 'check':
        p = ['E5', 'G5'][e.get('i', 0) % 2]
        add(fx, pulse(hz(p), 0.09, 0.25, 0.22, slide=1.18), t0, 1.0, 0.0)
    elif tp == 'send':
        add(fx, swish_sfx(0.28, 0.26, 800, 5800), t0, 1.0, 0.0)
        add(fx, pop_sfx(0.30, 660, 1280), t0 + 0.18, 1.0, 0.1)
        add(fx, pop_sfx(0.24, 880, 1520), t0 + 0.28, 1.0, 0.1)
    elif tp == 'hd':
        for k, p in enumerate(['C6', 'E6', 'G6', 'C7']):
            add(fx, S.note('glockenspiel', p, 0.8, 0.42), t0 + k * 0.05, 0.48, 0.2)
    elif tp == 'jump':
        d = min(0.15, e.get('d', 0.3) * 0.4)
        add(fx, pulse(340, d, 0.25, 0.15, slide=2.3), t0, 1.0, 0.1)
    elif tp == 'land':
        add(fx, pulse(115, 0.055, 0.5, 0.17 * e.get('v', 0.6)), t0, 1.0, 0.0)
        add(fx, crush(nz(0.045, 220, 2000, 0.17 * e.get('v', 0.6), 0.014)), t0, 1.0, 0.0)
    elif tp == 'step':
        add(fx, crush(nz(0.02, 1600, 5500, 0.05, 0.005), 4), t0, 1.0, 0.1)

room_bed = lp(rng.standard_normal((NS, 2)).astype(np.float32), 600) * db(-54)
silence_window(room_bed, 7.68, 8.74)
silence_window(room_bed, 52.85, 53.30)

# ═════════ User's Own Voiceover Recording (assets/user_voice.wav)
vo = np.zeros((NS, 2), np.float32)
uv, sr = sf.read(os.path.join(HERE, 'assets', 'user_voice.wav'), dtype='float32')
if uv.ndim > 1:
    uv = uv.mean(1)
if sr != SR:
    uv = soxr.resample(uv, sr, SR, quality='HQ')
uv = hp(uv, 75)
uv = compress(uv, thr=0.16, ratio=2.6)
add(vo, uv.astype(np.float32), 0.0, 1.0, 0.0)

speech_mask = (np.abs(vo).mean(1) > 0.012).astype(np.float32)
win = int(0.30 * SR)
held = np.convolve(speech_mask, np.ones(win) / win, mode='same')
duck_env = 1.0 - np.clip(held * 4.5, 0.0, 1.0)
duck_music = (1.0 - 0.72 * duck_env)[:, None]
duck_fx = (1.0 - 0.35 * duck_env)[:, None]

def rms(a):
    return float(np.sqrt(np.mean(a ** 2) + 1e-12))

vo_rms = rms(vo[np.abs(vo).mean(1) > 0.01])
mus_rms = rms(music * duck_music)
target_mus = vo_rms / db(11.0)
if mus_rms > 0:
    music = music * (target_mus / mus_rms)

mix = room_bed + music * duck_music + fx * duck_fx + vo
mix = limit(mix, ceil=0.90)

out_wav = os.path.join(HERE, 'out', 'mix.wav')
os.makedirs(os.path.dirname(out_wav), exist_ok=True)
sf.write(out_wav, mix, SR)
print(f"wrote {out_wav} ({DUR:.2f}s, {SR}Hz, peak={np.max(np.abs(mix)):.3f})")

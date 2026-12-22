"""Cut and level the raw ElevenLabs takes in assets/audio/elevenlabs/command/ into
public/audio/command/: each company's take split at its long pauses into the radio lines of
src/command/radio.ts (same order as there), the shots trimmed, the loops made seamless.
Run: python3 tools/command/sfx.py (needs numpy and ffmpeg)."""
import os
import re
import subprocess
import numpy as np

SRC = "assets/audio/elevenlabs/command"
OUT = "public/audio/command"
SR = 44100
SHOTS = {"tank-gun": 4.0, "autocannon": 1.1, "mortar": 5.0, "rocket": 2.6, "smoke": 4.0}
LOOPS = {"tracks": 1.0, "fire": 1.0, "morning": 2.0}
TAKES = {"voice-alder": "A", "voice-birch": "B", "voice-anvil": "C", "voice-hq": "MH"}


def read(name):
    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", f"{SRC}/{name}.mp3", "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"],
        check=True, capture_output=True,
    ).stdout
    return np.frombuffer(raw, dtype=np.float32).copy()


def write(name, a, rate="96k", sr=SR):
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "1", "-i", "-", "-ar", str(sr), "-b:a", rate, f"{OUT}/{name}.mp3"],
        input=a.astype(np.float32).tobytes(), check=True,
    )


def level(a, win=0.02):
    n = int(win * SR)
    return np.array([np.sqrt(np.mean(a[i : i + n] ** 2)) for i in range(0, len(a), n)]), n


os.makedirs(OUT, exist_ok=True)
for name, longest in SHOTS.items():
    a = read(name)
    on = max(0, int(np.argmax(np.abs(a) > 0.1 * np.abs(a).max())) - int(0.002 * SR))
    a = a[on : on + int(longest * SR)]
    fade = len(a) // 4
    a[-fade:] *= np.linspace(1, 0, fade) ** 2
    write(name, a * (0.93 / np.abs(a).max()))
    print(f"{name}: {len(a) / SR:.2f} s, starts at {on / SR:.2f}")

for name, over in LOOPS.items():
    a = read(name)
    n = int(over * SR)
    t = np.linspace(0, np.pi / 2, n)
    a[:n] = a[:n] * np.sin(t) + a[-n:] * np.cos(t)
    a = a[:-n]
    write(name, a * min(0.12 / np.sqrt(np.mean(a**2)), 0.95 / np.abs(a).max()))
    print(f"{name}: {len(a) / SR:.2f} s loop")

keys = re.findall(r"^  '([ABCMH]:[a-z:]+)':", open("src/command/radio.ts").read(), re.M)
for name, who in TAKES.items():
    want = [k for w in who for k in keys if k[0] == w]
    a = read(name)
    e, n = level(a)
    loud = np.nonzero(e > np.abs(a).max() * 0.012)[0]
    # The longest quiet stretches are the pauses between lines.
    gaps = sorted(range(1, len(loud)), key=lambda i: loud[i - 1] - loud[i])[: len(want) - 1]
    cut = [0, *sorted(gaps), len(loud)]
    for k, i, j in zip(want, cut, cut[1:]):
        s = a[max(0, (loud[i] - 2) * n) : (loud[j - 1] + 5) * n]
        s = s * min(0.1 / np.sqrt(np.mean(s**2)), 0.95 / np.abs(s).max())
        write(k.replace(":", "_"), s, "48k", 24000)
        print(f"{k}: {len(s) / SR:.2f} s")

"""Cut and level the raw ElevenLabs takes in assets/audio/elevenlabs/command/ into
public/audio/command/: each speaker's take split at its long pauses into the lines that takes.json
says it holds, the shots trimmed, the loops made seamless. Only lines that src/command/radio.ts
speaks are written; the others stay in the take.
Run: python3 tools/command/sfx.py (needs numpy and ffmpeg)."""
import json
import os
import re
import subprocess
import numpy as np

SRC = "assets/audio/elevenlabs/command"
OUT = "public/audio/command"
SR = 44100
SHOTS = {"tank-gun": 4.0, "autocannon": 1.1, "mortar": 5.0, "rocket": 2.6, "smoke": 4.0}
LOOPS = {"tracks": 1.0, "fire": 1.0, "morning": 2.0}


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

spoken = set(re.findall(r"^  '([A-Z]:[a-z:]+)':", open("src/command/radio.ts").read(), re.M))
for f in os.listdir(OUT):
    if re.match(r"[A-Z]_", f):
        os.remove(f"{OUT}/{f}")
for name, take in json.load(open(f"{SRC}/takes.json")).items():
    want = list(take["lines"])
    a = read(name)
    e, n = level(a)
    quiet = np.abs(a).max() * 0.012
    if "starts" in take:
        # ElevenLabs says when each line begins; the cut goes where it is quietest just before that.
        at = []
        for s in take["starts"]:
            i = int(s * SR / n)
            at.append(max(0, i - 20) + int(np.argmin(e[max(0, i - 20) : i + 3])))
        parts = []
        for i, j in zip(at, [*at[1:], len(e)]):
            on = i + np.nonzero(e[i:j] > quiet)[0]
            parts.append((on[0], on[-1]))
    else:
        # The longest quiet stretches are the pauses between lines.
        loud = np.nonzero(e > quiet)[0]
        gaps = sorted(range(1, len(loud)), key=lambda i: loud[i - 1] - loud[i])[: len(want) - 1]
        cut = [0, *sorted(gaps), len(loud)]
        parts = [(loud[i], loud[j - 1]) for i, j in zip(cut, cut[1:])]
    for k, (i, j) in zip(want, parts):
        if k not in spoken:
            continue
        s = a[max(0, (i - 2) * n) : (j + 5) * n]
        s = s * min(0.1 / np.sqrt(np.mean(s**2)), 0.95 / np.abs(s).max())
        write(k.replace(":", "_"), s, "48k", 24000)
        print(f"{k}: {len(s) / SR:.2f} s")

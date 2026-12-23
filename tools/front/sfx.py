"""Cut and level the raw ElevenLabs takes in assets/audio/elevenlabs/front/ into public/audio/front/,
and write src/front/lines.ts, which says what every cut line says. takes.json names the lines of each
take in order and, where known, when each begins.
Run: python3 tools/front/sfx.py (needs numpy and ffmpeg)."""
import json
import os
import subprocess
import numpy as np

SRC = "assets/audio/elevenlabs/front"
OUT = "public/audio/front"
SR = 44100
WIN = 0.02


def read(name):
    cmd = ["ffmpeg", "-v", "error", "-i", f"{SRC}/{name}.mp3", "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"]
    return np.frombuffer(subprocess.run(cmd, check=True, capture_output=True).stdout, dtype=np.float32).copy()


def write(name, a, rate="96k", sr=SR):
    cmd = ["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "1", "-i", "-"]
    subprocess.run([*cmd, "-ar", str(sr), "-b:a", rate, f"{OUT}/{name}.mp3"], input=a.astype(np.float32).tobytes(), check=True)


def cut(a, take):
    n = int(WIN * SR)
    e = np.array([np.sqrt(np.mean(a[i : i + n] ** 2)) for i in range(0, len(a), n)])
    loud = np.nonzero(e > np.abs(a).max() * 0.012)[0]
    want = len(take["lines"])
    if "starts" in take:
        at = []
        for s in take["starts"]:
            i = int(s / WIN)
            at.append(max(0, i - 15) + int(np.argmin(e[max(0, i - 15) : i + 3])) if i > 15 else 0)
        for i, j in zip(at, [*at[1:], len(e)]):
            on = loud[(loud >= i) & (loud < j)]
            yield on[0] * n, (on[-1] + 1) * n
    else:
        # The longest quiet stretches are the pauses between lines.
        gaps = sorted(range(1, len(loud)), key=lambda i: loud[i - 1] - loud[i])[: want - 1]
        edge = [0, *sorted(gaps), len(loud)]
        for i, j in zip(edge, edge[1:]):
            yield loud[i] * n, (loud[j - 1] + 1) * n


os.makedirs(OUT, exist_ok=True)
said = {}
for name, take in json.load(open(f"{SRC}/takes.json")).items():
    if not os.path.exists(f"{SRC}/{name}.mp3"):
        print(f"{name}: no take")
        continue
    a = read(name)
    for (key, text), (i, j) in zip(take["lines"].items(), cut(a, take)):
        s = a[max(0, i - int(0.03 * SR)) : j + int(0.08 * SR)]
        s = s * min(0.1 / np.sqrt(np.mean(s**2)), 0.95 / np.abs(s).max())
        write(key.replace(":", "_"), s, "48k", 24000)
        said[key] = text
        print(f"{key}: {len(s) / SR:.2f} s  {text}")

for name, over in {"building": 1.0}.items():
    a = read(name)
    n = int(over * SR)
    t = np.linspace(0, np.pi / 2, n)
    a[:n] = a[:n] * np.sin(t) + a[-n:] * np.cos(t)
    a = a[:-n]
    write(name, a * min(0.12 / np.sqrt(np.mean(a**2)), 0.95 / np.abs(a).max()))
for name, longest in {"placed": 2.6, "unload": 9.0}.items():
    a = read(name)
    on = max(0, int(np.argmax(np.abs(a) > 0.1 * np.abs(a).max())) - int(0.002 * SR))
    a = a[on : on + int(longest * SR)]
    fade = len(a) // 4
    a[-fade:] *= np.linspace(1, 0, fade) ** 2
    write(name, a * (0.93 / np.abs(a).max()))

with open("src/front/lines.ts", "w") as f:
    f.write("// Written by tools/front/sfx.py: what each recording in public/audio/front says.\n")
    f.write("export const LINES: Record<string, string> = {\n")
    for k, v in said.items():
        q = '"' if "'" in v else "'"
        f.write(f"  '{k}': {q}{v}{q},\n")
    f.write("};\n")

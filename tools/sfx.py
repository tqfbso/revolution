"""Trim, level and convert the raw ElevenLabs sound effects (assets/audio/elevenlabs/) into
the game's files (public/audio/<name>.mp3): mono, starting at the sound's onset, cut where
it has died away, faded out, peak-normalised. The ambience keeps its length and is made to
loop. Run: python3 tools/sfx.py (needs numpy and ffmpeg)."""
import subprocess
import numpy as np

SRC = "assets/audio/elevenlabs"
OUT = "public/audio"
SR = 44100
# name: (longest length in s, peak); the onset is found, the tail cut at -48 dB
SHAPES = {
    "rifle": (1.2, 0.9),
    "mg": (1.0, 0.9),
    "marksman": (2.0, 0.9),
    "distant": (2.5, 0.9),
    "crack": (0.4, 0.9),
    "impact": (0.5, 0.8),
    "grenade": (5.0, 0.95),
    "collapse": (6.0, 0.9),
    "reload": (2.5, 0.7),
}


def read(name):
    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", f"{SRC}/{name}.mp3", "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"],
        check=True,
        capture_output=True,
    ).stdout
    return np.frombuffer(raw, dtype=np.float32).copy()


def write(name, a, rate="96k"):
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "1", "-i", "-", "-b:a", rate, f"{OUT}/{name}.mp3"],
        input=a.astype(np.float32).tobytes(),
        check=True,
    )


for name, (longest, peak) in SHAPES.items():
    a = read(name)
    pk = np.abs(a).max()
    on = max(0, int(np.argmax(np.abs(a) > 0.1 * pk)) - int(0.002 * SR))
    a = a[on : on + int(longest * SR)]
    # cut where a 20 ms window stays below -48 dB of the peak from there on
    win = int(0.02 * SR)
    env = np.array([np.abs(a[i : i + win]).max() for i in range(0, len(a), win)])
    loud = np.nonzero(env > pk * 10 ** (-48 / 20))[0]
    end = min(len(a), (loud[-1] + 2) * win) if len(loud) else len(a)
    a = a[:end]
    fade = min(len(a) // 4, int(0.08 * SR))
    a[-fade:] *= np.linspace(1, 0, fade)
    a[: int(0.001 * SR)] *= np.linspace(0, 1, int(0.001 * SR))
    a *= peak / np.abs(a).max()
    write(name, a)
    print(f"{name}: {len(a) / SR:.2f} s")

# Ambience: a seamless loop by crossfading the last two seconds into the start.
a = read("ambience")
x = int(2 * SR)
head = a[:x] * np.linspace(0, 1, x) + a[-x:] * np.linspace(1, 0, x)
a = np.concatenate([head, a[x:-x]])
a *= 0.5 / np.abs(a).max()
write("ambience", a, "64k")
print(f"ambience: {len(a) / SR:.2f} s loop")

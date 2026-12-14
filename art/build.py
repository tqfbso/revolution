"""Builds the game's art from the scripts in this folder, headless, in one command:

    npm run art        (python art/build.py, with the `bpy` package installed)

Blender writes glTF to art/out/, then tools/compress.mjs writes the compressed files the
game loads to public/models/. Requires Blender as a Python module:
    pip install bpy==5.3.1   (Python 3.13)
"""

import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import building  # noqa: E402
import props  # noqa: E402
import car  # noqa: E402
import soldier  # noqa: E402

OUT = os.path.join(HERE, "out")  # raw; tools/compress.mjs writes public/models/


def main():
    os.makedirs(OUT, exist_ok=True)
    report = {}
    t = time.time()
    report["soldier"] = soldier.build(os.path.join(OUT, "soldier.glb"))
    report["soldier"]["seconds"] = round(time.time() - t, 1)
    t = time.time()
    report["car"] = car.build(os.path.join(OUT, "car.glb"))
    report["car"]["seconds"] = round(time.time() - t, 1)
    t = time.time()
    report["props"] = props.build(os.path.join(OUT, "props.glb"))
    report["props"]["seconds"] = round(time.time() - t, 1)
    block = os.path.join(OUT, "block.json")
    with open(block) as f:
        count = len(json.load(f)["buildings"])
    for i in range(count):
        t = time.time()
        name = f"building_{i}"
        report[name] = building.build(os.path.join(OUT, f"{name}.glb"), block, i)
        report[name]["seconds"] = round(time.time() - t, 1)
    for name in report:
        size = os.path.getsize(os.path.join(OUT, f"{name}.glb"))
        report[name]["kb"] = round(size / 1024)
    print(json.dumps(report, indent=1))


if __name__ == "__main__":
    main()

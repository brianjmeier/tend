"""Measure what a browser puts on screen, on the app's own route, and fail when it shakes.

The atlas can be clean and the screen still shake, so this reads the pixels and the timing a real
browser shows at Retina scale:
  renderer  one drawing in every cell; any change between frames is the renderer's own
  evenness  how long each moving frame stays up, in screen refreshes
  feet      frame-to-frame change on feet that are planted, in levels out of 255
  shimmer   pixels going lighter then darker on consecutive frames, which motion cannot do except at a turn

    PLAYWRIGHT_CORE=<path> [WEBKIT_RUN=<path>] python3 -B measure-displayed.py --out <dir> [--budget]
"""
from pathlib import Path
import argparse
import json
import os
import subprocess
import sys
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent
APP = ROOT.parents[2] / "dioxus/crates/tend-app"
COLUMNS, CELL_W, CELL_H = 8, 60, 64
REFRESH_MS = 1000 / 60
LONGEST_MOVING_MS = 150
FEET_TOP = {"quiet": 178 / 256, "attentive": 196 / 256, "working": 204 / 256, "presenting": 204 / 256}
LUMA = np.array([0.2126, 0.7152, 0.0722])
BUDGET = {"renderer_levels": 0, "uneven": 0.05, "feet": 0.40, "shimmer": 0.12}


def one_drawing_atlas(atlas, target):
    source = Image.open(atlas).convert("RGBA")
    cell = source.crop((0, 0, CELL_W, CELL_H))
    out = Image.new("RGBA", source.size)
    for y in range(0, source.height, CELL_H):
        for x in range(0, source.width, CELL_W):
            out.paste(cell, (x, y))
    out.save(target)


def stack(folder):
    return np.stack([np.array(Image.open(f).convert("RGB")).astype(float).dot(LUMA) for f in sorted(folder.glob("*.png"))])


def uneven(gaps):
    """The share of moving frames off the usual length. A short frame and a long one that together
    make two usual ones is one late refresh on a busy machine, not uneven timing."""
    moving = [g / REFRESH_MS for g in gaps if g < LONGEST_MOVING_MS]
    rounded = [round(m) for m in moving]
    usual = max(set(rounded), key=rounded.count)
    off, n = 0, 0
    while n < len(moving):
        late = n + 1 < len(moving) and abs(moving[n] + moving[n + 1] - 2 * usual) < 0.5
        if rounded[n] != usual and late:
            n += 2
            continue
        off += rounded[n] != usual
        n += 1
    return off / len(moving), usual


def pose_numbers(out, browser, pose, timing):
    blank = stack(out / browser / "null" / pose)
    shown = stack(out / browser / "atlas" / pose)[:-1]
    moves = np.diff(shown, axis=0)
    drawn = (np.abs(shown - shown[0, 0, 0]) > 2).any(0)
    feet = np.zeros_like(drawn)
    feet[int(drawn.shape[0] * FEET_TOP[pose]):] = True
    feet &= drawn
    back = np.where(moves[:-1] * moves[1:] < 0, np.minimum(np.abs(moves[:-1]), np.abs(moves[1:])), 0)
    share, usual = uneven(timing[browser][pose])
    return {
        "renderer_levels": float(np.abs(np.diff(blank, axis=0)).max()),
        "uneven": share,
        "refreshes": usual,
        "feet": float(np.abs(moves)[:, feet].mean()),
        "shimmer": float(back[:, drawn].mean()),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--budget", action="store_true")
    parser.add_argument("--app", type=Path, default=APP, help="A folder holding src/face and assets/tendy.png.")
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    atlas = args.app / "assets/tendy-indigo.png"
    blank = args.out / "one-drawing.png"
    one_drawing_atlas(atlas, blank)
    subprocess.run(["node", str(ROOT / "capture-displayed.cjs"), str(args.app), str(atlas), str(blank), str(args.out)], check=True, env=os.environ)
    timing = json.loads((args.out / "timing.json").read_text())
    failures = []
    for browser in timing:
        for pose in timing[browser]:
            n = pose_numbers(args.out, browser, pose, timing)
            print(f"{browser:8s} {pose:10s} renderer {n['renderer_levels']:4.1f}  every frame {n['refreshes']} refreshes, uneven {n['uneven'] * 100:3.0f}%  feet {n['feet']:5.3f}  shimmer {n['shimmer']:5.3f}")
            failures += [f"{browser} {pose} {k} {n[k]:.3f} over {limit}" for k, limit in BUDGET.items() if n[k] > limit]
    if args.budget:
        if failures:
            print("OVER BUDGET: " + "; ".join(failures))
            sys.exit(1)
        print("Within budget.")


if __name__ == "__main__":
    main()

"""Measure a Tendy atlas's own motion, frame against frame, and fail it over budget.

Flicker is how far a pixel strays from the line between its neighbours in time: real motion scores
low, redraw noise and wander score high, and nothing here depends on a reference atlas. It is also
read at quarter size, because that is how large the app draws these frames.
    python3 -B measure-motion.py <atlas>            print the numbers
    python3 -B measure-motion.py <atlas> --budget   exit 1 when a pose is over budget
"""
from pathlib import Path
import argparse
import json
import sys
import numpy as np
from PIL import Image

SOURCE_LAYOUT = {"quiet": (0, 24, False), "attentive": (3, 24, False), "working": (6, 24, False), "presenting": (9, 24, False)}
SOURCE_ROWS = 12
COLUMNS, FRAME_W, FRAME_H = 8, 240, 256
MANIFEST = Path(__file__).resolve().parent / "bundle/manifest.json"
PAPER = np.array([128.0, 128.0, 128.0])
QUARTER = 4
BUDGET = {
    "quiet": {"flicker_small": 0.25, "wander": 0.10},
    "attentive": {"flicker_small": 0.20, "wander": 0.15},
    "working": {"flicker_small": 0.40, "wander": 0.25},
    "presenting": {"flicker_small": 0.35, "wander": 0.60},
}


def layout_of(atlas):
    """Each pose's first row, frame count, and whether its last frame repeats its first."""
    if atlas.shape[0] == SOURCE_ROWS * FRAME_H:
        return SOURCE_LAYOUT
    poses = json.loads(MANIFEST.read_text())["poses"]
    return {name: (pose["row"], pose["frames"], pose["playback"] == "loop") for name, pose in poses.items()}


def pose_frames(atlas, row, count, seam):
    cell = lambda i: atlas[(row + i // COLUMNS) * FRAME_H:(row + i // COLUMNS + 1) * FRAME_H, (i % COLUMNS) * FRAME_W:(i % COLUMNS + 1) * FRAME_W]
    return np.stack([cell(0 if seam and i == count - 1 else i) for i in range(count)])


def on_paper(frames):
    cover = frames[..., 3:] / 255
    return frames[..., :3] * cover + PAPER * (1 - cover)


def quarter(frames):
    n, h, w, c = frames.shape
    return frames[:, :h // QUARTER * QUARTER, :w // QUARTER * QUARTER].reshape(n, h // QUARTER, QUARTER, w // QUARTER, QUARTER, c).mean((2, 4))


def centroids(frames):
    tracks = []
    for frame in frames:
        ys, xs = np.nonzero(frame[..., 3] > 128)
        tracks.append((xs.mean(), ys.mean()))
    return np.array(tracks)


def wander_of(track):
    average = np.stack([np.roll(track, shift, axis=0) for shift in (-2, -1, 0, 1, 2)]).mean(0)
    return float(np.sqrt(((track - average) ** 2).sum(-1).mean()))


def flicker(paper):
    return np.abs(paper[1:-1] - (paper[:-2] + paper[2:]) / 2).mean(-1)


def measure(atlas):
    result = {}
    for pose, (row, count, seam) in layout_of(atlas).items():
        frames = pose_frames(atlas, row, count, seam)
        paper = on_paper(frames)
        figure = (frames[..., 3] > 16).any(0)
        steps = np.abs(np.diff(paper, axis=0)).mean(-1)[:, figure].mean(1)
        track = centroids(frames)
        moves = np.linalg.norm(np.diff(track, axis=0), axis=1)
        result[pose] = {
            "step": float(steps.mean()),
            "step_max": float(steps.max()),
            "flicker": float(flicker(paper)[:, figure].mean()),
            "flicker_small": float(flicker(quarter(paper)).mean()),
            "wander": wander_of(track),
            "move": float(moves.mean()),
            "move_max": float(moves.max()),
        }
    return result


def over_budget(numbers):
    return [f"{pose}: {name} {numbers[pose][name]:.2f} over {limit:.2f}" for pose, limits in BUDGET.items() for name, limit in limits.items() if numbers[pose][name] > limit]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("atlas", type=Path)
    parser.add_argument("--budget", action="store_true")
    args = parser.parse_args()
    numbers = measure(np.array(Image.open(args.atlas).convert("RGBA")).astype(float))
    for pose, n in numbers.items():
        print(f"{pose:10s} frame step {n['step']:5.2f} (worst {n['step_max']:5.2f})  flicker {n['flicker']:5.2f}, at quarter size {n['flicker_small']:4.2f}  centroid wander {n['wander']:4.2f}px  centroid step {n['move']:4.2f}px (worst {n['move_max']:4.2f})")
    if args.budget:
        failures = over_budget(numbers)
        if failures:
            print("OVER BUDGET: " + "; ".join(failures))
            sys.exit(1)
        print("Within budget.")


if __name__ == "__main__":
    main()

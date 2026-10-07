"""Encode canonical atlas rectangles as lossless animated WebP evidence."""
from pathlib import Path
import json
import subprocess

ROOT = Path(__file__).resolve().parent
PUBLIC = ROOT.parents[2] / "packages/renderer/public/tendy"


def build():
    manifest = json.loads((PUBLIC / "manifest.json").read_text())
    frames = manifest["framesmeta"]["canonical"]
    for name, pose in manifest["poses"].items():
        args = ["magick", "-background", "none", "-dispose", "Background"]
        sequence = [frame for frame in frames if frame["pose"] == name]
        for frame, duration in zip(sequence, pose["durationsMs"]):
            rect = frame["rect"]
            geometry = f'{int(rect["width"])}x{int(rect["height"])}+{int(rect["x"])}+{int(rect["y"])}'
            args += ["-delay", str(round(duration / 10)), "(", str(PUBLIC / "tendy-canonical.png"),
                     "-crop", geometry, "+repage", ")"]
        args += ["-loop", "1" if pose["playback"] == "once" else "0",
                 "-define", "webp:lossless=true", "-quality", "100", str(ROOT / "evidence" / f"{name}.webp")]
        subprocess.run(args, check=True)
    print("Encoded four canonical animation proofs.")


if __name__ == "__main__":
    build()

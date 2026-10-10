"""Package ImageGen artwork by copying registered rectangles with ImageMagick."""
from pathlib import Path
import hashlib
import json
import subprocess

ROOT = Path(__file__).resolve().parent
REPO = ROOT.parents[2]
PUBLIC = REPO / "backlog/tendy-companion/animation-sprites/bundle"


def copy_frames(frames, output, width=1920, height=3072):
    args = ["magick", "-size", f"{width}x{height}", "xc:none"]
    for frame in frames:
        source = frame["sourceRect"]
        destination = frame["destination"]
        args += [
            "(", str(REPO / frame["source"]), "-crop",
            f'{source["width"]}x{source["height"]}+{source["x"]}+{source["y"]}',
            "+repage", ")", "-geometry",
            f'+{destination["x"]}+{destination["y"]}',
            "-compose", "Copy", "-composite",
        ]
    subprocess.run(args + ["-depth", "8", str(output)], check=True)


def build():
    metadata = json.loads((ROOT / "source-frames.json").read_text())
    manifest_path = PUBLIC / "manifest.json"
    manifest = json.loads(manifest_path.read_text())
    for name, variant in manifest["variants"].items():
        frames = metadata["frames"] if name == "canonical" else metadata["variantFrames"][name]
        copy_frames(frames, PUBLIC / variant["file"], variant["nativeWidth"], variant["nativeHeight"])
    for variant in manifest["variants"].values():
        variant["sha256"] = hashlib.sha256((PUBLIC / variant["file"]).read_bytes()).hexdigest()
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n")
    print("Packed five 24-frame four-pose atlases; updated manifest hashes.")


if __name__ == "__main__":
    build()

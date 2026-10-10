"""Encode declared canonical rectangles as lossless animated WebP evidence."""
from pathlib import Path
import argparse
import importlib.util
import json
import subprocess
from PIL import Image

ROOT = Path(__file__).resolve().parent
PUBLIC = ROOT.parents[2] / "backlog/tendy-companion/animation-sprites/bundle"


def build(output_directory, expected_frames=24):
    spec = importlib.util.spec_from_file_location("tendy_asset_verifier", ROOT / "verify-assets.py")
    verifier = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(verifier)
    manifest = json.loads((PUBLIC / "manifest.json").read_text())
    verifier.validate_manifest(manifest, expected_frames)
    canonical = manifest["variants"]["canonical"]
    verifier.require(canonical.get("pixelRatio", 1) == 1, "Canonical WebP proof requires density 1; no per-frame rescaling.")
    atlas = PUBLIC / canonical["file"]
    records = manifest["framesmeta"]["canonical"]
    output_directory.mkdir(parents=True, exist_ok=True)
    receipt = {"status": "passed", "source": canonical["file"], "sourceSha256": canonical["sha256"], "animations": []}
    for name, pose in manifest["poses"].items():
        args = ["magick", "-background", "none", "-dispose", "Background"]
        sequence = sorted((frame for frame in records if frame["pose"] == name), key=lambda frame: frame["frame"])
        verifier.require([frame["frame"] for frame in sequence] == list(range(pose["frames"])), name, "incomplete proof sequence")
        for frame, duration in zip(sequence, pose["durationsMs"]):
            verifier.require(float(duration).is_integer(), name, "WebP proof requires integer millisecond durations.")
            rect = frame["rect"]
            verifier.require(all(float(rect[k]).is_integer() for k in ("x", "y", "width", "height")), name, "Canonical proof source coordinates must be integral.")
            registration = frame.get("registration", {"x": 0, "y": 0})
            verifier.require(all(float(registration[k]).is_integer() for k in ("x", "y")), name, "Proof registration must be integral.")
            geometry = f'{int(rect["width"])}x{int(rect["height"])}+{int(rect["x"])}+{int(rect["y"])}'
            placement = f'{int(registration["x"]):+d}{int(registration["y"]):+d}'
            args += ["-delay", f"{duration}x1000", "(", "-size", "240x256", "canvas:none", "(", str(atlas),
                     "-crop", geometry, "+repage", ")", "-geometry", placement, "-composite", ")"]
        destination = output_directory / f"{name}.webp"
        args += ["-loop", "1" if pose["playback"] == "once" else "0", "-define", "webp:lossless=true", "-quality", "100", str(destination)]
        subprocess.run(args, check=True)
        proof = Image.open(destination)
        loop = proof.info.get("loop")
        verifier.require(loop == (1 if pose["playback"] == "once" else 0), name, "WebP loop contract mismatch", loop)
        verifier.require(proof.n_frames == pose["frames"], name, "WebP encoder changed frame count", proof.n_frames)
        times = []
        for frame in range(proof.n_frames):
            proof.seek(frame)
            proof.load()
            times.append(proof.info["duration"])
        verifier.require(times == pose["durationsMs"], name, "WebP frame timings differ", times)
        receipt["animations"].append({"pose": name, "file": destination.name, "frames": proof.n_frames,
                                      "durationsMs": times, "durationMs": sum(times), "loop": loop,
                                      "lastFrame": pose["frames"] - 1, "staticFrame": pose["staticFrame"],
                                      "sha256": verifier.digest(destination.read_bytes())})
    (output_directory / "animation-proofs.json").write_text(json.dumps(receipt, indent=2) + "\n")
    print(f"Encoded and checked four canonical proofs with {expected_frames} frames each.")
    return receipt


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--expected-frames", type=int, default=24)
    parser.add_argument("--output-directory", type=Path, default=ROOT / "evidence")
    args = parser.parse_args()
    build(args.output_directory, args.expected_frames)

"""Package ImageGen artwork by copying registered rectangles with ImageMagick."""
from pathlib import Path
import hashlib
import json
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parent
REPO = ROOT.parents[2]
PUBLIC = REPO / "packages/renderer/public/tendy"


def copy_frames(frames, output, width=1920, height=1024):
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
    copy_frames(metadata["frames"], PUBLIC / "tendy-canonical.png")
    with tempfile.TemporaryDirectory(prefix="tendy-original-sprites-") as folder:
        quiet = Path(folder) / "quiet.png"
        for name, frames in metadata["colorQuietFrames"].items():
            copy_frames(frames, quiet, height=256)
            variant = manifest["variants"][name]
            width, height = variant["nativeWidth"], variant["nativeHeight"]
            row_height = height // 4
            # One density conversion applies to the complete Quiet row.
            subprocess.run([
                "magick", "-size", f"{width}x{height}", "xc:none",
                "(", str(quiet), "-resize", f"{width}x{row_height}!", ")",
                "-geometry", "+0+0", "-compose", "Copy", "-composite",
                "(", str(REPO / metadata["colorStandingSource"][name]), ")",
                "-geometry", f"+0+{row_height}", "-compose", "Copy", "-composite",
                "-depth", "8", str(PUBLIC / variant["file"]),
            ], check=True)
    for variant in manifest["variants"].values():
        variant["sha256"] = hashlib.sha256((PUBLIC / variant["file"]).read_bytes()).hexdigest()
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n")
    print("Packed five original four-pose atlases; updated manifest hashes.")


if __name__ == "__main__":
    build()

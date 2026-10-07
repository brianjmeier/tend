"""Read-only PNG/metadata checks. Pillow is used for analysis, never image edits."""
from pathlib import Path
import hashlib
import json
import math
from PIL import Image

ROOT = Path(__file__).resolve().parent
REPO = ROOT.parents[2]
PUBLIC = REPO / "packages/renderer/public/tendy"


def digest(value):
    return hashlib.sha256(value).hexdigest()


def verify():
    manifest = json.loads((PUBLIC / "manifest.json").read_text())
    originals = json.loads((ROOT / "unchanged-poses.json").read_text())
    sources = json.loads((ROOT / "source-frames.json").read_text())
    assert manifest["grid"] == {"columns": 8, "rows": 4, "frameWidth": 240, "frameHeight": 256}
    assert list(manifest["poses"]) == ["quiet", "attentive", "working", "presenting"]
    result = {"status": "passed", "logicalFrames": 0, "variants": [], "canonicalSourceCopies": 0}
    for name, variant in manifest["variants"].items():
        path = PUBLIC / variant["file"]
        assert digest(path.read_bytes()) == variant["sha256"], (name, "file hash")
        image = Image.open(path)
        assert image.mode == "RGBA", (name, image.mode)
        assert image.size == (variant["nativeWidth"], variant["nativeHeight"])
        alpha = image.getchannel("A")
        assert alpha.getextrema()[0] == 0 and alpha.getextrema()[1] >= 250
        standing = originals[name]
        untouched = digest(image.crop((0, standing["startY"], image.width, image.height)).tobytes())
        assert untouched == standing["unchangedRowsSha256"], (name, "other three poses changed")
        frames = manifest["framesmeta"][name]
        assert len(frames) == 32
        record = {"variant": name, "size": list(image.size), "alphaExtrema": list(alpha.getextrema()),
                  "otherThreePosesUnchanged": True, "frames": []}
        for pose_name, pose in manifest["poses"].items():
            assert pose["frames"] == 8 and len(pose["durationsMs"]) == 8
            assert all(duration > 0 for duration in pose["durationsMs"])
            sequence = [frame for frame in frames if frame["pose"] == pose_name]
            assert [frame["frame"] for frame in sequence] == list(range(8))
            assert pose["playback"] == ("once" if pose_name == "presenting" else "loop")
            assert pose["staticFrame"] == (7 if pose_name == "presenting" else 0)
            if pose["playback"] == "loop":
                assert sequence[-1]["rect"] == sequence[0]["rect"]
            for frame in sequence:
                rect = frame["rect"]
                assert rect["x"] >= 0 and rect["y"] >= 0
                assert rect["x"] + rect["width"] <= image.width + 0.001
                assert rect["y"] + rect["height"] <= image.height + 0.001
                box = (math.floor(rect["x"]), math.floor(rect["y"]),
                       math.ceil(rect["x"] + rect["width"]), math.ceil(rect["y"] + rect["height"]))
                crop = alpha.crop(box)
                bounds = crop.point(lambda value: 255 if value >= 128 else 0).getbbox()
                assert bounds, (name, pose_name, frame["frame"], "empty frame")
                assert min(bounds[0], bounds[1], crop.width - bounds[2], crop.height - bounds[3]) >= 5, (
                    name, pose_name, frame["frame"], "art at frame boundary", bounds)
                record["frames"].append({"pose": pose_name, "frame": frame["frame"], "bboxAlpha128": list(bounds)})
                result["logicalFrames"] += 1
        result["variants"].append(record)
    canonical = Image.open(PUBLIC / "tendy-canonical.png").convert("RGBA")
    for frame in sources["frames"]:
        source = Image.open(REPO / frame["source"]).convert("RGBA")
        s, d = frame["sourceRect"], frame["destination"]
        before = source.crop((s["x"], s["y"], s["x"] + s["width"], s["y"] + s["height"]))
        after = canonical.crop((d["x"], d["y"], d["x"] + d["width"], d["y"] + d["height"]))
        assert before.tobytes() == after.tobytes(), (frame["pose"], frame["frame"], "source pixels changed")
        result["canonicalSourceCopies"] += 1
    assert result["logicalFrames"] == 160 and result["canonicalSourceCopies"] == 32
    (ROOT / "pixel-checks.json").write_text(json.dumps(result, indent=2) + "\n")
    print("PASS: five RGBA atlases, 160 bounded logical frames, 32 exact source copies; other three poses unchanged.")


if __name__ == "__main__":
    verify()

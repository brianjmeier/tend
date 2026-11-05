"""Read-only atlas, colour and motion checks; optional JSON receipt, never image edits."""
from pathlib import Path
import argparse
import hashlib
import importlib.util
import json
import math
import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parent
REPO = ROOT.parents[2]
PUBLIC = REPO / "backlog/tendy-companion/animation-sprites/bundle"
POSES = ("quiet", "attentive", "working", "presenting")
VARIANTS = ("canonical", "sage", "lavender", "ochre", "rose", "teal", "berry", "blue")
SCARF_TOLERANCE = 1.0
SCARF_REACH = 6
REFRESH_MS = 1000 / 60
STEP_REFRESHES = 2


def require(condition, *detail):
    if not condition:
        raise ValueError(" / ".join(map(str, detail)))


def digest(value):
    return hashlib.sha256(value).hexdigest()


def local_file(base, relative):
    require(isinstance(relative, str), "Source path must be a string")
    path = (base / relative).resolve()
    require(path.is_relative_to(base.resolve()), relative, "path outside scoped directory")
    return path


def rectangle(rect, size, label, integer=False):
    require(isinstance(rect, dict), label, "missing rectangle")
    require(all(isinstance(rect.get(k), (int, float)) and math.isfinite(rect[k]) for k in ("x", "y", "width", "height")), label, "non-finite rectangle")
    if integer:
        require(all(float(rect[k]).is_integer() for k in ("x", "y", "width", "height")), label, "exact source copies require integer coordinates")
    x, y, width, height = (rect[k] for k in ("x", "y", "width", "height"))
    require(x >= 0 and y >= 0 and width > 0 and height > 0 and x + width <= size[0] + 0.001 and y + height <= size[1] + 0.001, label, "rectangle outside native image")
    return x, y, width, height


def validate_manifest(manifest, expected_frames=None):
    require(manifest.get("schemaVersion") == 1, "schemaVersion must be 1")
    grid = manifest["grid"]
    require(grid.get("columns") == 8 and isinstance(grid.get("rows"), int) and grid["rows"] > 0, "eight columns and positive row count required")
    require(grid.get("frameWidth") == 240 and grid.get("frameHeight") == 256, "logical viewport must be 240×256")
    require(tuple(manifest["poses"]) == POSES, "expected four named poses")
    require(set(manifest["variants"]) == set(VARIANTS), "expected eight scarf colours")
    occupied = set()
    for name, pose in manifest["poses"].items():
        count = pose["frames"]
        require(isinstance(count, int) and count > 0, name, "positive frame count required")
        if expected_frames is not None:
            require(count == expected_frames, name, f"expected {expected_frames} frames, received {count}")
        times = pose["durationsMs"]
        require(len(times) == count and all(isinstance(t, (int, float)) and math.isfinite(t) and t > 0 for t in times), name, "one positive duration per frame required")
        require(abs(sum(times) / REFRESH_MS - round(sum(times) / REFRESH_MS)) < 0.05, name, "cycle must be a whole number of screen refreshes")
        require(all(abs(t - STEP_REFRESHES * REFRESH_MS) <= 1 for t in times[1:-1]), name, "every moving frame must last two screen refreshes")
        require(pose["playback"] == ("once" if name == "presenting" else "loop"), name, "wrong playback contract")
        require(pose["staticFrame"] == (count - 1 if name == "presenting" else 0), name, "wrong static frame")
        start = pose["row"]
        require(isinstance(start, int) and start >= 0, name, "invalid starting row")
        for row in range(start, start + math.ceil(count / grid["columns"])):
            require(row < grid["rows"] and row not in occupied, name, "overlapping or out-of-range pose row")
            occupied.add(row)
    require(len(occupied) == grid["rows"], "every atlas row must belong to a pose")
    return sum(pose["frames"] for pose in manifest["poses"].values())


def sibling(filename):
    spec = importlib.util.spec_from_file_location(filename.replace("-", "_").removesuffix(".py"), ROOT / filename)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def colour_holds(editions, name, variant, atlas, base, tokens, bands):
    """The manifest's colour is the token's, the atlas wears it, and only the scarf differs from the base."""
    edition = next(entry for entry in editions.EDITIONS if entry["key"] == name)
    require(variant["scarfToken"] == edition["token"], name, "scarf token differs from the build's")
    expected = editions.colour_of(edition, tokens)
    require(variant["scarfColor"] == expected, name, f"manifest colour {variant['scarfColor']} drifted from {expected}; rerun build-editions.py")
    require((atlas[..., 3] == base[..., 3]).all(), name, "alpha differs from the base")
    measured = {}
    base_lab = editions.to_lab(base.astype(float))
    scarf = editions.solid_scarf(base, base_lab)
    lab = editions.to_lab(atlas.astype(float))
    target = editions.to_lab(editions.rgb_of(expected)[None])[0]
    for pose, (top, bottom) in bands.items():
        distance = float(np.linalg.norm(np.median(lab[top:bottom][scarf[top:bottom]], axis=0) - target))
        require(distance <= SCARF_TOLERANCE, name, pose, f"scarf is {distance:.2f} from {expected}")
        measured[pose] = round(distance, 3)
    reach = np.array(Image.fromarray((scarf * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(SCARF_REACH * 2 + 1))) > 0
    away = (base[..., 3] > 200) & ~reach
    changed = int((atlas[..., :3][away] != base[..., :3][away]).any(-1).sum())
    require(changed == 0, name, f"{changed} opaque pixels more than {SCARF_REACH}px from the scarf changed")
    return measured


def verify(expected_frames=None):
    manifest = json.loads((PUBLIC / "manifest.json").read_text())
    editions = sibling("build-editions.py")
    motion = sibling("measure-motion.py")
    tokens = editions.token_values(editions.TOKENS.read_text())
    base = np.array(Image.open(editions.BASE).convert("RGBA"))
    per_variant = validate_manifest(manifest, expected_frames)
    result = {"status": "passed", "expectedFramesPerPose": expected_frames, "logicalFrames": 0,
              "logicalFramesPerContext": per_variant, "variants": [], "scarfDistance": {}, "motion": motion.measure(base.astype(float))}
    over = motion.over_budget(result["motion"])
    require(not over, "motion over budget", over)
    for name in VARIANTS:
        variant = manifest["variants"][name]
        path = local_file(PUBLIC, variant["file"])
        require(path.suffix.lower() == ".png" and digest(path.read_bytes()) == variant["sha256"], name, "declared PNG hash mismatch")
        image = Image.open(path)
        require(image.mode == "RGBA", name, "atlas must be RGBA")
        require(image.size == (variant["nativeWidth"], variant["nativeHeight"]), name, "native dimension mismatch")
        ratio = variant.get("pixelRatio", 1)
        require(isinstance(ratio, (int, float)) and math.isfinite(ratio) and ratio > 0, name, "invalid atlas density")
        alpha = image.getchannel("A")
        require(alpha.getextrema()[0] == 0 and alpha.getextrema()[1] >= 250, name, "missing transparent/opaque alpha")
        records = manifest["framesmeta"][name]
        require(len(records) == per_variant, name, "one framesmeta record per logical frame required")
        record = {"variant": name, "size": list(image.size), "pixelRatio": ratio,
                  "alphaExtrema": list(alpha.getextrema()), "frames": []}
        for pose_name, pose in manifest["poses"].items():
            sequence = sorted((frame for frame in records if frame["pose"] == pose_name), key=lambda frame: frame["frame"])
            require([frame["frame"] for frame in sequence] == list(range(pose["frames"])), name, pose_name, "missing/duplicate frame identity")
            if pose["playback"] == "loop":
                require(sequence[-1]["rect"] == sequence[0]["rect"] and sequence[-1].get("registration", {"x": 0, "y": 0}) == sequence[0].get("registration", {"x": 0, "y": 0}), name, pose_name, "loop seam must alias first source rectangle and registration")
            for frame in sequence:
                label = (name, pose_name, frame["frame"])
                rect = rectangle(frame["rect"], image.size, label)
                require(isinstance(frame["row"], int) and 0 <= frame["row"] < manifest["grid"]["rows"] and isinstance(frame["column"], int) and 0 <= frame["column"] < manifest["grid"]["columns"], label, "invalid source row/column")
                if "sourceColumn" in frame:
                    require(isinstance(frame["sourceColumn"], int) and 0 <= frame["sourceColumn"] < manifest["grid"]["columns"], label, "invalid aliased source column")
                registration = frame.get("registration", {"x": 0, "y": 0})
                require(all(isinstance(registration.get(k), (int, float)) and math.isfinite(registration[k]) for k in ("x", "y")), label, "invalid logical registration")
                box = (math.floor(rect[0]), math.floor(rect[1]), math.ceil(rect[0] + rect[2]), math.ceil(rect[1] + rect[3]))
                crop = alpha.crop(box)
                bounds = crop.point(lambda value: 255 if value >= 128 else 0).getbbox()
                require(bounds, label, "empty foreground")
                require(min(bounds[0], bounds[1], crop.width - bounds[2], crop.height - bounds[3]) >= 5, label, "foreground at source rectangle boundary", bounds)
                logical = ((box[0] + bounds[0] - rect[0]) / ratio + registration["x"],
                           (box[1] + bounds[1] - rect[1]) / ratio + registration["y"],
                           (box[0] + bounds[2] - rect[0]) / ratio + registration["x"],
                           (box[1] + bounds[3] - rect[1]) / ratio + registration["y"])
                require(logical[0] >= 0 and logical[1] >= 0 and logical[2] <= 240 and logical[3] <= 256, label, "density/registration clips foreground", logical)
                record["frames"].append({"pose": pose_name, "frame": frame["frame"], "bboxAlpha128": list(bounds), "logicalBboxAlpha128": list(logical)})
                result["logicalFrames"] += 1
        result["scarfDistance"][name] = colour_holds(editions, name, variant, np.array(image), base, tokens, editions.pose_bands(manifest))
        result["variants"].append(record)
    require(result["logicalFrames"] == per_variant * len(VARIANTS), "logical frame total mismatch")
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--expected-frames", type=int, help="Require this many frames in every pose.")
    parser.add_argument("--output", type=Path, help="Optional receipt path; no output file is written by default.")
    args = parser.parse_args()
    result = verify(args.expected_frames)
    if args.output:
        args.output.write_text(json.dumps(result, indent=2) + "\n")
    print(f'PASS: eight RGBA atlases from one base, {result["logicalFrames"]} bounded logical frames, colours on their tokens, motion within budget.')


if __name__ == "__main__":
    main()

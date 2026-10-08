"""Measure complete ImageGen figures and register source rectangles, without pixel edits."""
from pathlib import Path
import argparse
import json
from PIL import Image

ROOT = Path(__file__).resolve().parent
REPO = ROOT.parents[2]
POSES = ["quiet", "attentive", "working", "presenting"]
VARIANTS = ["canonical", "sage", "lavender", "ochre", "rose"]


def measure(path):
    image = Image.open(path).convert("RGBA")
    width, height = image.size
    alpha = list(image.getchannel("A").getdata())
    seen = bytearray(width * height)
    figures = []
    for start, opacity in enumerate(alpha):
        if opacity < 128 or seen[start]:
            continue
        queue = [start]
        seen[start] = 1
        xs, ys = [], []
        while queue:
            at = queue.pop()
            y, x = divmod(at, width)
            xs.append(x)
            ys.append(y)
            neighbors = []
            if x:
                neighbors.append(at - 1)
            if x + 1 < width:
                neighbors.append(at + 1)
            if y:
                neighbors.append(at - width)
            if y + 1 < height:
                neighbors.append(at + width)
            for neighbor in neighbors:
                if not seen[neighbor] and alpha[neighbor] >= 128:
                    seen[neighbor] = 1
                    queue.append(neighbor)
        if len(xs) < 1000:
            continue
        box = [min(xs), min(ys), max(xs) + 1, max(ys) + 1]
        row = int((box[1] + box[3]) / 2 / (height / 4))
        bottom = [x for x, y in zip(xs, ys) if y >= box[3] - 12]
        pivot = [round(sum(bottom) / len(bottom)), box[3] - 1]
        figures.append({"row": row, "box": box, "pivot": pivot})
    if len(figures) != 24:
        raise ValueError(f"{path}: expected 24 complete figures, got {len(figures)}")
    ordered = []
    for row in range(4):
        values = sorted((figure for figure in figures if figure["row"] == row), key=lambda figure: figure["box"][0])
        if len(values) != 6:
            raise ValueError(f"{path}: source row {row} does not contain six complete figures")
        ordered.extend(values)
    return ordered, image.size


def register(source_order, variants):
    result = {"method": "Complete source figures copied as exact RGBA rectangles. One planted-foot registration per frame; no individual resizing or warping.",
              "sourceOrder": source_order, "frames": [], "variantFrames": {}, "sourceSheets": []}
    for variant in variants:
        frames = []
        for pose_index, pose in enumerate(POSES):
            path = ROOT / "assets/v2" / f"{pose}-{variant}.png"
            figures, size = measure(path)
            order = source_order.get(pose, list(range(24)))
            if sorted(order) != list(range(24)):
                raise ValueError(f"{pose}: source order must be a permutation of 24 frames")
            for frame in range(24):
                source_frame = order[0] if frame == 23 and pose != "presenting" else order[frame]
                figure = figures[source_frame]
                left, top, right, bottom = figure["box"]
                x, y = max(0, left - 4), max(0, top - 4)
                right, bottom = min(size[0], right + 4), min(size[1], bottom + 4)
                width, height = right - x, bottom - y
                px, py = figure["pivot"]
                dx, dy = 120 - (px - x), 232 - (py - y)
                if min(dx, dy) < 0 or dx + width > 240 or dy + height > 256:
                    raise ValueError(f"{variant}/{pose}/{frame}: figure does not fit shared viewport")
                row, column = pose_index * 3 + frame // 8, frame % 8
                frames.append({"pose": pose, "frame": frame, "source": str(path.relative_to(REPO)),
                               "sourceFrame": source_frame, "sourceRect": {"x": x, "y": y, "width": width, "height": height},
                               "destination": {"x": column * 240 + dx, "y": row * 256 + dy, "width": width, "height": height}})
            result["sourceSheets"].append({"pose": pose, "variant": variant, "path": str(path.relative_to(REPO)), "size": list(size)})
        if variant == "canonical":
            result["frames"] = frames
        else:
            result["variantFrames"][variant] = frames
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-order", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--canonical-only", action="store_true")
    args = parser.parse_args()
    ordering = json.loads(args.source_order.read_text())
    metadata = register(ordering, ["canonical"] if args.canonical_only else VARIANTS)
    args.output.write_text(json.dumps(metadata, indent=2) + "\n")
    print(f"Registered {len(metadata['sourceSheets'])} sheets; 24 frames per pose.")

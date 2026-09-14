"""Read-only analysis of the exported A study; uses existing ffmpeg, stdlib only."""
import json
import pathlib
import statistics
import subprocess

root = pathlib.Path(__file__).resolve().parent
side = 160
raw = subprocess.check_output([
    "ffmpeg", "-v", "error", "-i", str(root.parent / "paper-A.mp4"),
    "-vf", f"scale={side}:{side}", "-pix_fmt", "gray", "-f", "rawvideo", "-"
])
frames = [raw[i:i + side * side] for i in range(0, len(raw), side * side)]
boxes = []
for number, frame in enumerate(frames, 1):
    ink = [i for i, value in enumerate(frame) if value < 128]
    xs, ys = [i % side for i in ink], [i // side for i in ink]
    boxes.append(dict(frame=number, x0=min(xs), x1=max(xs)+1,
                      y0=min(ys), y1=max(ys)+1, ink_pixels=len(ink)))

def difference(a, b):
    return sum(abs(x-y) for x, y in zip(a, b)) / len(a)

deltas = [difference(a, b) for a, b in zip(frames, frames[1:])]
seam = difference(frames[-1], frames[0])
sizes = {}
for name, box, glyph in [("xs",14,10), ("sm",20,13), ("md",30,15), ("lg",44,24)]:
    # The source uses 2.4 world units per 24-unit SVG box and 4.4 camera units.
    video = glyph * 4.4 / 2.4
    scale = video / side
    overflow = []
    for b in boxes:
        excess = max((side/2-b['x0'])*scale-box/2,
                     (b['x1']-side/2)*scale-box/2,
                     (side/2-b['y0'])*scale-box/2,
                     (b['y1']-side/2)*scale-box/2, 0)
        if excess > 0:
            overflow.append((b['frame'], excess))
    sizes[name] = dict(box_px=box, glyph_px=glyph, video_css_px=video,
        thresholded_overflow_frames=len(overflow),
        max_thresholded_overflow_px=max((v for _,v in overflow), default=0),
        min_ink_width_px=min(b['x1']-b['x0'] for b in boxes)*scale,
        min_ink_height_px=min(b['y1']-b['y0'] for b in boxes)*scale)

report = dict(source="paper-A.mp4", frames=len(frames), analysis_size=side,
    ink_threshold=128, note="Thresholded raster proxy; excludes faint antialiasing. No perceptual seam or product acceptance claim.",
    adjacent_frame_mae_median=statistics.median(deltas),
    adjacent_frame_mae_max=max(deltas), seam_mae=seam,
    seam_percentile_vs_adjacent=100*sum(d <= seam for d in deltas)/len(deltas),
    sizes=sizes, frame_bounds=boxes)
(root / "measurements.json").write_text(json.dumps(report, indent=2)+"\n")
print(json.dumps({k:v for k,v in report.items() if k != 'frame_bounds'}, indent=2))

"""Rebuild each pose as one master drawing moved by a motion field smoothed over time.

Every source frame is a separate drawing, so redraw noise reaches every pixel on every step. Here a
pose's frames are the same pixels warped, so only real motion is left to see.

The source's 24 frames at 43-58 ms are also too few and land unevenly: a browser shows a change on a
screen refresh, so 57 ms alternates 50 and 67 ms on screen. The pose is sampled between source frames
at one frame per two refreshes (30 per second), every change just after a refresh, and it eases out
of and into its holds. Run from anywhere:
    python3 -B smooth-base.py --source assets/base/tendy-source.png --output assets/base/tendy-base.png
"""
from __future__ import annotations
from dataclasses import dataclass
from pathlib import Path
import argparse
import json
import numpy as np
from PIL import Image

FRAME_W, FRAME_H, COLUMNS = 240, 256, 8
FRAMES = 24
PIVOT_Y = 232
ARM_EDGE_X = 62
SHOULDER_ZONE_X = 76
MASTER_HEAD_X = 64
TARGET_HEAD_X = 76
REFRESH_MS = 1000 / 60
REFRESHES_PER_STEP = 2
AFTER_REFRESH_MS = 4
MANIFEST = Path(__file__).resolve().parent / "bundle/manifest.json"


@dataclass(frozen=True)
class Arm:
    drawing: int
    pivot: tuple
    root: float
    sigma: float


@dataclass(frozen=True)
class Plan:
    row: int
    master: int
    sigma: float
    distrusted: tuple
    loop: bool
    feet_top: int
    lids: tuple
    arm: Arm | None
    hold_in: int
    steps: int
    cycle: int
    ease: float


PLANS = {
    "quiet": Plan(row=0, master=0, sigma=3.0, distrusted=(8, 9, 10, 11, 12, 13), loop=True, feet_top=178, lids=((8, 8), (9, 10), (10, 10), (11, 10), (12, 10), (13, 8)), arm=None, hold_in=54, steps=28, cycle=177, ease=0.2),
    "attentive": Plan(row=3, master=0, sigma=2.0, distrusted=(16, 17), loop=True, feet_top=196, lids=(), arm=None, hold_in=42, steps=38, cycle=183, ease=0.2),
    "working": Plan(row=6, master=0, sigma=1.5, distrusted=(), loop=True, feet_top=204, lids=(), arm=None, hold_in=13, steps=38, cycle=114, ease=0.0),
    "presenting": Plan(row=9, master=7, sigma=1.5, distrusted=(), loop=False, feet_top=204, lids=(), arm=Arm(drawing=8, pivot=(76.0, 132.0), root=20.0, sigma=1.0), hold_in=25, steps=34, cycle=135, ease=0.2),
}


def cells(atlas, plan):
    frames = []
    for i in range(FRAMES):
        y = (plan.row + i // COLUMNS) * FRAME_H
        x = (i % COLUMNS) * FRAME_W
        frames.append(atlas[y:y + FRAME_H, x:x + FRAME_W])
    return np.stack(frames)


def gauss(image, sigma):
    radius = int(max(1, round(3 * sigma)))
    kernel = np.exp(-0.5 * (np.arange(-radius, radius + 1) / sigma) ** 2)
    kernel /= kernel.sum()
    out = image
    for axis in (0, 1):
        pad = [(0, 0)] * out.ndim
        pad[axis] = (radius, radius)
        padded = np.pad(out, pad, mode="edge")
        cum = np.zeros_like(padded)
        for offset, weight in enumerate(kernel):
            slicer = [slice(None)] * out.ndim
            slicer[axis] = slice(offset, offset + out.shape[axis])
            cum[tuple([slice(None)] * axis + [slice(0, out.shape[axis])])] += weight * padded[tuple(slicer)]
        out = cum[tuple([slice(None)] * axis + [slice(0, out.shape[axis])])]
    return out


def premultiplied(frame):
    alpha = frame[..., 3:] / 255.0
    return np.concatenate([frame[..., :3] * alpha, frame[..., 3:]], axis=-1)


def unpremultiplied(frame):
    alpha = np.clip(frame[..., 3:], 0, 255)
    safe = np.maximum(alpha / 255.0, 1e-3)
    rgb = np.clip(frame[..., :3] / safe, 0, 255)
    return np.concatenate([rgb, alpha], axis=-1)


def sample(image, xs, ys):
    h, w = image.shape[:2]
    xs = np.clip(xs, 0, w - 1.001)
    ys = np.clip(ys, 0, h - 1.001)
    x0, y0 = xs.astype(int), ys.astype(int)
    fx, fy = (xs - x0)[..., None], (ys - y0)[..., None]
    return (image[y0, x0] * (1 - fx) * (1 - fy) + image[y0, x0 + 1] * fx * (1 - fy)
            + image[y0 + 1, x0] * (1 - fx) * fy + image[y0 + 1, x0 + 1] * fx * fy)


def sharp_sample(image, xs, ys):
    h, w = image.shape[:2]
    xs = np.clip(xs, 1, w - 3.001)
    ys = np.clip(ys, 1, h - 3.001)
    x0, y0 = xs.astype(int), ys.astype(int)
    tx, ty = xs - x0, ys - y0

    def weights(t):
        return np.stack([
            -0.5 * t ** 3 + t ** 2 - 0.5 * t,
            1.5 * t ** 3 - 2.5 * t ** 2 + 1,
            -1.5 * t ** 3 + 2 * t ** 2 + 0.5 * t,
            0.5 * t ** 3 - 0.5 * t ** 2,
        ], axis=-1)

    wx, wy = weights(tx), weights(ty)
    out = np.zeros(xs.shape + (image.shape[-1],))
    for j in range(4):
        for i in range(4):
            out += image[y0 + j - 1, x0 + i - 1] * (wx[..., i] * wy[..., j])[..., None]
    return out


def shrink(image):
    h, w = image.shape[:2]
    h2, w2 = h // 2, w // 2
    return image[:h2 * 2, :w2 * 2].reshape(h2, 2, w2, 2, -1).mean((1, 3))


def enlarge_flow(flow, shape):
    h, w = shape
    ys, xs = np.mgrid[0:h, 0:w].astype(float)
    return sample(flow, xs / 2, ys / 2) * 2


def field(master, target, levels=5, iterations=6):
    """Displacement u with master(x + u(x)) close to target(x). Both premultiplied RGBA."""
    pyramid = [(master, target)]
    for _ in range(levels - 1):
        pyramid.append((shrink(pyramid[-1][0]), shrink(pyramid[-1][1])))
    u = np.zeros(pyramid[-1][0].shape[:2] + (2,))
    for level, (m, t) in enumerate(reversed(pyramid)):
        if level:
            u = enlarge_flow(u, m.shape[:2])
        h, w = m.shape[:2]
        ys, xs = np.mgrid[0:h, 0:w].astype(float)
        for _ in range(iterations):
            warped = sample(m, xs + u[..., 0], ys + u[..., 1])
            gx = np.gradient(warped, axis=1)
            gy = np.gradient(warped, axis=0)
            diff = t - warped
            axx = gauss((gx * gx).sum(-1), 3.0)
            axy = gauss((gx * gy).sum(-1), 3.0)
            ayy = gauss((gy * gy).sum(-1), 3.0)
            bx = gauss((gx * diff).sum(-1), 3.0)
            by = gauss((gy * diff).sum(-1), 3.0)
            floor = 1e-3 * max(1.0, float((axx + ayy).max())) + 1.0
            axx_r, ayy_r = axx + floor, ayy + floor
            det = axx_r * ayy_r - axy * axy
            du = np.stack([(ayy_r * bx - axy * by) / det, (axx_r * by - axy * bx) / det], axis=-1)
            u = gauss(u + du, 1.5)
    return u


def temporal(flows, sigma, loop):
    radius = int(round(3 * sigma))
    kernel = np.exp(-0.5 * (np.arange(-radius, radius + 1) / sigma) ** 2)
    kernel /= kernel.sum()
    n = FRAMES - 1 if loop else FRAMES
    out = np.zeros_like(flows)
    for i in range(n):
        for offset, weight in zip(range(-radius, radius + 1), kernel):
            if loop:
                j = (i + offset) % n
            else:
                j = min(n - 1, max(0, i + offset))
            out[i] += weight * flows[j]
    if loop:
        out[FRAMES - 1] = out[0]
    return out


def planted(flows, feet_top):
    weight = np.clip((PIVOT_Y - 8 - np.arange(FRAME_H)) / max(1, PIVOT_Y - 8 - feet_top), 0, 1)
    weight = weight * weight * (3 - 2 * weight)
    return flows * weight[None, :, None, None]


def bridged(flows, distrusted):
    out = flows.copy()
    trusted = [i for i in range(FRAMES) if i not in distrusted]
    for i in distrusted:
        before = max(j for j in trusted if j < i)
        after = min(j for j in trusted if j > i)
        t = (i - before) / (after - before)
        out[i] = flows[before] * (1 - t) + flows[after] * t
    return out


def render(master, flow):
    ys, xs = np.mgrid[0:FRAME_H, 0:FRAME_W].astype(float)
    return np.clip(sharp_sample(master, xs + flow[..., 0], ys + flow[..., 1]), 0, 255)


def eye_mask(frames_rgba, indices):
    mask = np.zeros(frames_rgba.shape[1:3], bool)
    for i in indices:
        frame = frames_rgba[i]
        mask |= (frame[..., :3].max(-1) < 70) & (frame[..., 3] > 200)
    grown = gauss(mask.astype(float)[..., None], 2.5)[..., 0] > 0.04
    return np.clip(gauss(grown.astype(float)[..., None], 1.5)[..., 0], 0, 1)


def with_lids(rendered, source, flows_clean, plan):
    """The drawn frames with the blink laid over, and how much of each pixel the lid owns."""
    out = rendered.copy()
    cover = np.zeros(rendered.shape[:3] + (1,))
    for frame, key in plan.lids:
        drawn = premultiplied(source[key])
        shift = flows_clean[key] - flows_clean[frame]
        ys, xs = np.mgrid[0:FRAME_H, 0:FRAME_W].astype(float)
        moved = sharp_sample(drawn, xs + shift[..., 0], ys + shift[..., 1])
        open_eyes = unpremultiplied(rendered[frame])
        mask = eye_mask(np.stack([open_eyes, unpremultiplied(moved)]), [0, 1])[..., None]
        out[frame] = rendered[frame] * (1 - mask) + moved * mask
        cover[frame] = mask
    return out, cover


def scarf_rows(frame):
    r, g, b, a = frame[..., 0], frame[..., 1], frame[..., 2], frame[..., 3]
    return (a > 200) & (b > r * 1.3) & (b > g * 1.3)


def without_arm(frame, head_x):
    """Premultiplied copy of a frame with everything left of the body cleared. The arm is its own layer."""
    out = frame.copy()
    near = scarf_rows(unpremultiplied(frame))[:, :SHOULDER_ZONE_X]
    edges = {y: np.nonzero(near[y])[0].min() for y in range(FRAME_H) if near[y].sum() >= 3}
    top = min(edges)
    widest = min(edges, key=edges.get)
    for y in range(FRAME_H):
        if y < top:
            edge = head_x
        elif y <= widest:
            edge = edges.get(y, head_x)
        else:
            edge = ARM_EDGE_X + 4
        out[y, :edge] = 0
    return out


def arm_track(frames, flows, arm):
    px, py = arm.pivot
    angle, reach = [], []
    for i in range(FRAMES):
        moved = (px - flows[i][int(py), int(px), 0], py - flows[i][int(py), int(px), 1])
        ys, xs = np.nonzero((frames[i][..., 3] > 128) & (np.arange(FRAME_W)[None, :] < ARM_EDGE_X))
        if len(xs) == 0:
            raise ValueError(f"presenting frame {i}: no arm pixels left of x={ARM_EDGE_X}")
        d = np.hypot(xs - moved[0], ys - moved[1])
        far = np.argsort(d)[-40:]
        angle.append(np.arctan2((ys[far] - moved[1]).mean(), (xs[far] - moved[0]).mean()))
        reach.append(d[far].mean())
    angle = np.unwrap(np.array(angle))
    reach = np.array(reach)
    radius = int(round(3 * arm.sigma))
    kernel = np.exp(-0.5 * (np.arange(-radius, radius + 1) / arm.sigma) ** 2)
    kernel /= kernel.sum()
    pad = lambda v: np.convolve(np.pad(v, radius, mode="edge"), kernel, mode="valid")
    return pad(angle), pad(reach)


def arm_layer(drawing, arm, drawn_angle, drawn_reach, angle, reach, pivot):
    ys, xs = np.mgrid[0:FRAME_H, 0:FRAME_W].astype(float)
    dx, dy = xs - pivot[0], ys - pivot[1]
    s = dx * np.cos(angle) + dy * np.sin(angle)
    t = -dx * np.sin(angle) + dy * np.cos(angle)
    s_source = np.maximum(s * drawn_reach / reach, arm.root)
    px = arm.pivot[0] + s_source * np.cos(drawn_angle) - t * np.sin(drawn_angle)
    py = arm.pivot[1] + s_source * np.sin(drawn_angle) + t * np.cos(drawn_angle)
    layer = sample(drawing, px, py)
    layer[s < -2] = 0
    return np.clip(layer, 0, 255)


def over(top, bottom):
    cover = np.clip(top[..., 3:], 0, 255) / 255.0
    return top + bottom * (1 - cover)


def clean(frames):
    pre = np.stack([premultiplied(f) for f in frames])
    faint = frames[..., 3] <= 16
    pre[faint] = 0
    return pre


def eased(u, ramp):
    """Where a move stands at share u of its time, starting and stopping at rest."""
    if ramp == 0:
        return u
    peak = 2 * ramp * (1 - ramp)
    if u < ramp:
        return u * u / peak
    if u > 1 - ramp:
        return 1 - (1 - u) ** 2 / peak
    return (u - ramp / 2) / (1 - ramp)


def source_times(plan):
    """For each output frame, the moment of the source it shows."""
    return [(FRAMES - 1) * eased(k / plan.steps, plan.ease) for k in range(plan.steps + 1)]


def key_at(keys, t, loop):
    """Catmull-Rom through per-frame keys, so a sampled path has no corners at the keys."""
    n = FRAMES - 1 if loop else FRAMES
    pick = (lambda j: keys[j % n]) if loop else (lambda j: keys[min(n - 1, max(0, j))])
    i = int(np.floor(t))
    f = t - i
    a, b, c, d = pick(i - 1), pick(i), pick(i + 1), pick(i + 2)
    return 0.5 * (2 * b + (c - a) * f + (2 * a - 5 * b + 4 * c - d) * f ** 2 + (3 * b - a - 3 * c + d) * f ** 3)


def smooth_pose(frames, plan):
    pre = clean(frames)
    if plan.arm:
        source = np.stack([without_arm(f, TARGET_HEAD_X) for f in pre])
        master = without_arm(pre[plan.master], MASTER_HEAD_X)
    else:
        source = pre
        master = pre[plan.master]
    flows = np.stack([field(master, source[i]) for i in range(FRAMES)])
    calm = planted(temporal(bridged(flows, plan.distrusted), plan.sigma, plan.loop), plan.feet_top)
    keyed, cover = with_lids(np.stack([render(master, calm[i]) for i in range(FRAMES)]), frames, calm, plan)
    if plan.arm:
        angles, reaches = arm_track(frames, calm, plan.arm)
        limb = pre[plan.arm.drawing].copy()
        limb[:, ARM_EDGE_X:] = 0
    out = []
    for t in source_times(plan):
        flow = key_at(calm, t, plan.loop)
        drawn = render(master, flow)
        i = min(int(t), FRAMES - 2)
        f = t - i
        lid = (1 - f) * cover[i] + f * cover[i + 1]
        drawn = drawn * (1 - lid) + ((1 - f) * keyed[i] + f * keyed[i + 1]) * lid
        if plan.arm:
            px, py = plan.arm.pivot
            pivot = (px - flow[int(py), int(px), 0], py - flow[int(py), int(px), 1])
            drawn = over(drawn, arm_layer(limb, plan.arm, angles[plan.arm.drawing], reaches[plan.arm.drawing], key_at(angles, t, False), key_at(reaches, t, False), pivot))
        out.append(unpremultiplied(drawn))
    return np.stack(out)


def layout():
    """Each pose's first atlas row, with eight frames to a row."""
    rows, row = {}, 0
    for name, plan in PLANS.items():
        rows[name] = row
        row += (plan.steps + 1 + COLUMNS - 1) // COLUMNS
    return rows, row


def durations(plan):
    """Milliseconds per frame, every change falling just after a screen refresh, the cycle a whole number of refreshes."""
    moments = [plan.hold_in + REFRESHES_PER_STEP * k for k in range(plan.steps)]
    edges = [0] + [int(round(m * REFRESH_MS + AFTER_REFRESH_MS)) for m in moments] + [int(round(plan.cycle * REFRESH_MS))]
    return [b - a for a, b in zip(edges, edges[1:])]


def frame_record(name, plan, row, k):
    aliased = 0 if plan.loop and k == plan.steps else k
    y, x = row + aliased // COLUMNS, aliased % COLUMNS
    return {"pose": name, "frame": k, "row": y, "column": x, "logicalRow": row + k // COLUMNS, "logicalColumn": k % COLUMNS, "sourceColumn": x,
            "rect": {"x": x * FRAME_W, "y": y * FRAME_H, "width": FRAME_W, "height": FRAME_H}, "registration": {"x": 0, "y": 0}, "pivot": {"x": 120, "y": PIVOT_Y}}


def write_layout():
    manifest = json.loads(MANIFEST.read_text())
    rows, total = layout()
    manifest["grid"]["rows"] = total
    manifest["atlas"]["height"] = total * FRAME_H
    records = []
    for name, plan in PLANS.items():
        pose = manifest["poses"][name]
        pose.update(row=rows[name], frames=plan.steps + 1, durationsMs=durations(plan), staticFrame=0 if plan.loop else plan.steps)
        records += [frame_record(name, plan, rows[name], k) for k in range(plan.steps + 1)]
    manifest["framesmeta"] = {key: records for key in manifest["variants"]}
    manifest["production"]["scope"] = "One base, seven scarf colours; 30 frames a second while moving; artwork and offline preview only."
    MANIFEST.write_text(json.dumps(manifest, indent=2) + "\n")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--only", choices=list(PLANS), action="append")
    args = parser.parse_args()
    atlas = np.array(Image.open(args.source).convert("RGBA")).astype(float)
    rows, total = layout()
    shape = (total * FRAME_H, COLUMNS * FRAME_W, 4)
    canvas = np.zeros(shape)
    if args.output.exists():
        kept = np.array(Image.open(args.output).convert("RGBA")).astype(float)
        if kept.shape == shape:
            canvas = kept
    for name, plan in PLANS.items():
        if args.only and name not in args.only:
            continue
        frames = smooth_pose(cells(atlas, plan), plan)
        for k, frame in enumerate(frames):
            y = (rows[name] + k // COLUMNS) * FRAME_H
            x = (k % COLUMNS) * FRAME_W
            canvas[y:y + FRAME_H, x:x + FRAME_W] = frame
        print(json.dumps({"pose": name, "master": plan.master, "frames": len(frames)}))
    Image.fromarray(np.rint(canvas).astype(np.uint8)).save(args.output, optimize=True)
    write_layout()


if __name__ == "__main__":
    main()

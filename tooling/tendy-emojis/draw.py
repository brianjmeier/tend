# /// script
# requires-python = "==3.12.*"
# dependencies = ["numpy==2.5.5", "scipy==1.18.1", "pillow==13.0.0", "opencv-python-headless==5.1.0.95"]
# ///
"""Cut Tendy's drawings into matching parts, for apps/site/tendy/morph.js to move.

    uv run tooling/tendy-emojis/draw.py            write morph.json and morph.webp
    uv run tooling/tendy-emojis/draw.py --check    say whether they are what this makes

Then run `bun fmt apps/site/tendy/morph.json`. Every part has the same outline points in every
drawing, so a leaf can become a leaf. What a hand or a rocket covers is filled in from around it.
The outlines are in outlines.py.
"""

import io
import itertools
import json
import sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image
from scipy import ndimage as nd
from scipy.spatial import Delaunay

from outlines import ORDER, PARTS, POSES, PROPS, oval

HERE = Path(__file__).resolve().parent
SITE = HERE.parents[1] / "apps/site/tendy"
# Outline points between two landmarks, and how much finer than the drawing a part is cut.
STEPS, FINE = 16, 4


def load(n):
    if n == "peek":
        im = np.asarray(Image.open(SITE / "peek.webp").convert("RGBA")).astype(np.float32)
        a = im[..., 3:] / 255
        f = np.dstack([im[..., :3] * a, im[..., 3]])
        f = cv2.GaussianBlur(f, (0, 0), 0.45)
        M = np.array([[0.66, 0, -83 + 0.66 / 2 - 0.5], [0, 0.66, 10 + 0.66 / 2 - 0.5]])
        f = cv2.warpAffine(f, M, (512, 512), flags=cv2.INTER_LINEAR)
        al = f[..., 3:]
        return (
            np.dstack([np.where(al > 0, f[..., :3] * 255 / np.maximum(al, 1), 0), al])
            .clip(0, 255)
            .astype(np.float32)
        )
    im = Image.open(SITE / "standing.png" if n == "standing" else HERE / "drawings" / f"{n}.webp").convert(
        "RGBA"
    )
    if n == "standing":
        a = np.asarray(im).astype(np.float32)
        a[..., :3] *= a[..., 3:] / 255
        a = np.dstack(
            [np.asarray(Image.fromarray(a[..., k]).resize((480, 512), Image.LANCZOS)) for k in range(4)]
        ).clip(0, 255)
        al = a[..., 3:]
        a[..., :3] = np.where(al > 0, a[..., :3] * 255 / np.maximum(al, 1), 0)
        c = np.zeros((512, 512, 4), np.float32)
        c[:, 16:496] = a
        return c.clip(0, 255)
    return np.asarray(im).astype(np.float32)


DRAWING = {p: load(p) for p in POSES}


def spline(pts, closed, n=16):
    pts = np.array(pts, float)
    out = []
    m = len(pts)
    for i in range(m if closed else m - 1):
        g = lambda k: pts[k % m] if closed else pts[min(max(k, 0), m - 1)]
        a, b, c, d = g(i - 1), g(i), g(i + 1), g(i + 2)
        # centripetal, so close points do not make loops
        t = [0]
        for u, v in ((a, b), (b, c), (c, d)):
            t.append(t[-1] + max(np.hypot(*(v - u)) ** 0.5, 1e-3))
        for x in np.linspace(t[1], t[2], n, endpoint=False):
            A1 = (t[1] - x) / (t[1] - t[0]) * a + (x - t[0]) / (t[1] - t[0]) * b
            A2 = (t[2] - x) / (t[2] - t[1]) * b + (x - t[1]) / (t[2] - t[1]) * c
            A3 = (t[3] - x) / (t[3] - t[2]) * c + (x - t[2]) / (t[3] - t[2]) * d
            B1 = (t[2] - x) / (t[2] - t[0]) * A1 + (x - t[0]) / (t[2] - t[0]) * A2
            B2 = (t[3] - x) / (t[3] - t[1]) * A2 + (x - t[1]) / (t[3] - t[1]) * A3
            out.append((t[2] - x) / (t[2] - t[1]) * B1 + (x - t[1]) / (t[2] - t[1]) * B2)
    return np.array(out)


def resample(path, n):
    d = np.r_[0, np.cumsum(np.hypot(*np.diff(path, axis=0).T))]
    s = np.linspace(0, d[-1], n, endpoint=False)
    return np.c_[np.interp(s, d, path[:, 0]), np.interp(s, d, path[:, 1])]


def outline(part, pose):
    v = PARTS[part][pose]
    if isinstance(v, tuple):
        kind, (x0, y0, x1, y1), lms = v
        im = DRAWING[pose][y0:y1, x0:x1, :3]
        big = cv2.resize(im, None, fx=4, fy=4, interpolation=cv2.INTER_CUBIC)
        if kind == "dark":
            m = big.mean(2) < 125
        else:
            m = (big[..., 2] < 100) & (big[..., 0] > 200)
        lab, k = nd.label(m)
        m = lab == 1 + np.argmax(nd.sum(m, lab, range(1, k + 1)))
        m = nd.binary_fill_holes(m)
        c = max(cv2.findContours(m.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)[0], key=len)[
            :, 0
        ].astype(float)
        c = np.c_[
            nd.gaussian_filter1d(c[:, 0], 3, mode="wrap"), nd.gaussian_filter1d(c[:, 1], 3, mode="wrap")
        ]
        c = (c + 0.5) / 4 - 0.5 + [x0, y0]
        area = np.sum(c[:, 0] * np.roll(c[:, 1], -1) - c[:, 1] * np.roll(c[:, 0], -1))
        if area < 0:
            c = c[::-1]
        ix = [int(np.argmin(np.hypot(*(c - l).T))) for l in lms]
        c = np.roll(c, -ix[0], axis=0)
        ix = [(i - ix[0]) % len(c) for i in ix] + [len(c)]
        assert ix == sorted(ix), (part, pose, ix)
        cc = np.r_[c, c[:1]]
        return np.concatenate([resample(cc[a : b + 1], STEPS) for a, b in itertools.pairwise(ix)])
    flat = []
    marks = [0]
    for q in v:
        if q is None:
            marks.append(len(flat))
        else:
            flat.append(q)
    n = 16
    path = spline(flat, True, n)
    path = np.r_[path, path[:1]]
    marks = [m * n for m in marks] + [len(path) - 1]
    o = np.concatenate([resample(path[a : b + 1], STEPS) for a, b in itertools.pairwise(marks)])
    return o if part.startswith("shine") else snap(o, pose, part)


def snap(o, pose, part):
    im = DRAWING[pose]
    a = im[..., 3:] / 255
    f = np.dstack([im[..., :3] * a + 110 * (1 - a), im[..., 3:]])
    f = nd.gaussian_filter(f, (1, 1, 0))
    t = np.roll(o, -2, 0) - np.roll(o, 2, 0)
    t /= np.hypot(*t.T)[:, None] + 1e-6
    nrm = np.c_[t[:, 1], -t[:, 0]]
    r = np.arange(-4, 4.01, 0.5)
    S = np.stack(
        [
            np.dstack(
                [
                    nd.map_coordinates(
                        f[..., k], [(o[:, 1] + nrm[:, 1] * d - 0.0), (o[:, 0] + nrm[:, 0] * d)], order=1
                    )
                    for k in range(4)
                ]
            )[0]
            for d in r
        ]
    )  # d,n,4
    g = np.sqrt(((S[2:] - S[:-2]) ** 2).sum(2))
    g *= np.exp(-((r[1:-1] / 3) ** 2))[:, None]
    b = g.argmax(0)
    off = r[1:-1][b]
    w = np.clip(g.max(0) / 40 - 0.4, 0, 1)
    off = nd.median_filter(off, 7, mode="wrap")
    num = nd.gaussian_filter1d(off * w, 1.6, mode="wrap")
    den = nd.gaussian_filter1d(w + 0.05, 1.6, mode="wrap")
    return o + nrm * (num / den)[:, None]


def raster(o, scale=FINE):
    m = np.zeros((512 * scale, 512 * scale), np.uint8)
    cv2.fillPoly(m, [np.round((o * scale + scale / 2 - 0.5) * 16).astype(np.int32)], 255, cv2.LINE_AA, 4)
    return cv2.resize(m, (512, 512), interpolation=cv2.INTER_AREA).astype(np.float32) / 255


OUTLINE = {(k, p): outline(k, p) for k in PARTS for p in POSES}
for k, (p, pts, _x) in PROPS.items():
    o = spline(pts, True, 8) if not k.startswith("bit") else np.array(pts, float)
    if k in ("body", "footL", "footR", "tail", "heart", "hat", "blushL", "blushR"):
        o = snap(resample(np.r_[spline(pts, True, 16), spline(pts, True, 16)[:1]], 160), p, k)
    OUTLINE[k, p] = o
MASK = {k: raster(o) for k, o in OUTLINE.items()}


def fill(rgb, known):
    # push-pull, then relaxed so that it is smooth
    lv = [(rgb * known[..., None], known.astype(np.float32))]
    while min(lv[-1][1].shape) > 1:
        c, w = lv[-1]
        h, x = (np.array(w.shape) + 1) // 2
        c2 = cv2.resize(c, (x, h), interpolation=cv2.INTER_AREA)
        w2 = cv2.resize(w, (x, h), interpolation=cv2.INTER_AREA)
        s = np.where(w2 > 0, 1 / np.maximum(w2, 1e-6), 0)
        full = np.minimum(w2 * 4, 1)
        lv.append((c2 * (s * full)[..., None], full))
    up = lv[-1][0] / np.maximum(lv[-1][1], 1e-6)[..., None]
    for c, w in lv[-2::-1]:
        up = cv2.resize(up, w.shape[::-1], interpolation=cv2.INTER_LINEAR)
        up = c + up * (1 - w[..., None])
    k = known[..., None].astype(bool)
    for _i in range(160):
        up = np.where(k, rgb, cv2.blur(up, (3, 3)))
    return up


SHADOW = {
    "handL": 7,
    "handR": 7,
    "rocket": 6,
    "heart": 7,
    "hat": 10,
    "eyeL": 6,
    "eyeR": 6,
    "air": 5,
    "rockL": 3,
    "rockR": 3,
    "tail": 7,
    "water": 4,
    "fire": 4,
    "scarf": 3,
    "head": 4,
    "leafL": 3,
    "leafR": 3,
}
yy, xx = np.mgrid[:512, :512]


def layer(k, p):
    im = DRAWING[p]
    m = MASK[k, p]
    if k.startswith("shine"):
        # one soft oval, the same drawing in every eye
        o = OUTLINE[k, p]
        c = o.mean(0)
        d = o - c
        A = np.linalg.pinv(np.cov(d.T) * 2 + np.eye(2) * 1e-6)
        q = np.stack([xx - c[0], yy - c[1]], -1)
        r = np.sqrt(np.maximum((q @ A * q).sum(-1), 0))
        return np.dstack(
            [
                np.full((512, 512, 3), 255.0),
                255 * np.clip((1.02 - r) / 0.45, 0, 1) * (p in ("standing", "shipit", "peek")),
            ]
        )
    over = np.zeros((512, 512), bool)
    for j in ORDER[ORDER.index(k) + 1 :]:
        if (j, p) in MASK:
            if k == "leafL" and j == "leafR":
                r = 1
            elif p == "avatar" and j in ("eyeL", "eyeR"):
                r = 16
            elif p == "wow" and k == "head":
                r = 15
            elif k == "leafR" and j == "hat":
                r = 24
            else:
                r = SHADOW.get(j, 3)
            over |= nd.distance_transform_edt(MASK[j, p] < 0.5) <= r
    vis = (m > 0.5) & ~over
    known = (
        (
            nd.distance_transform_edt(m > 0.5)
            > (
                11
                if (k, p) == ("handL", "shipit")
                else 4
                if k.startswith("hand")
                else 2.5
                if k in ("head", "scarf")
                else 1.6
            )
        )
        & ~over
        & (im[..., 3] > 250)
    )
    if k == "scarf" and p == "shipit":
        known &= xx < 128
    if k == "scarf" and p == "standing":
        known &= xx < 300
    if k == "scarf":
        known &= im[..., 2] > im[..., 0] * 1.5
    if k == "head":
        known &= (im[..., 0] > im[..., 2] * 0.92) | (p == "avatar")
    if k.startswith("eye") and p in ("standing", "shipit", "peek"):
        known &= (im[..., :3].mean(2) < 62) & (
            ((xx - (208 if k == "eyeL" else 283)) ** 2 + (yy - (186 if k == "eyeL" else 200)) ** 2 > 90)
            | (p != "standing")
        )
    if known.sum() < 20:
        known = vis & (im[..., 3] > 128)
    if k == "handR" and p == "standing":
        known = (MASK["body", p] > 0.99) & (yy > 362) & (yy < 388) & (xx < 300)
    rgb = fill(im[..., :3], known)
    if k == "scarf" and p == "shipit":  # the end behind the rocket is the end we can see, turned round
        turned = np.zeros_like(rgb)
        turned[:, 1:401] = rgb[:, 400:0:-1]
        f = np.clip((xx - 240) / 40, 0, 1)[..., None]
        rgb = rgb * (1 - f) + turned * f
    a = m.copy()
    # the drawing's own soft edge where nothing covers the part
    if k in PROPS and k not in ("body",):
        a = np.where(over, m, np.minimum(m, im[..., 3] / 255))
    if p == "avatar" and k.startswith("eye"):
        d = nd.distance_transform_edt(m < 0.5)
        a = np.maximum(m, np.clip(1 - (d - 1) / 15, 0, 1))
        rgb = np.where((d < 17)[..., None], im[..., :3], rgb)
    if p == "avatar" and k.startswith("leaf"):
        d = nd.distance_transform_edt(m < 0.5)
        low = yy < 146
        a = np.where(low & (d < 5) & ~(MASK["leafL", p] + MASK["leafR", p] > 0.5), im[..., 3] / 255, m)
        rgb = np.where((d < 5)[..., None] & (im[..., 3:] > 30), im[..., :3], rgb)
    return np.dstack([rgb.clip(0, 255), a * 255])


LAYER = {k: layer(*k) for k in OUTLINE}
PLACE = {p: (1, 0, -10) for p in POSES}
PLACE["standing"] = (1, 0, 0)
PLACE["peek"] = (1.1515, 253 - 251 * 1.1515, 466 - 399.4 * 1.1515)


def world(p, o):
    e, x, y = PLACE[p]
    return (np.asarray(o, float) + 0.5) * e + [x, y]


W = 2048
PAD = 6
rects = []
for k, (key, l) in enumerate(LAYER.items()):
    ys, xs = np.where((l[..., 3] > 2) | ((MASK[key] > 0) if key in MASK else False))
    x0, y0, x1, y1 = (
        max(xs.min() - PAD, 0),
        max(ys.min() - PAD, 0),
        min(xs.max() + PAD + 1, 512),
        min(ys.max() + PAD + 1, 512),
    )
    rects.append([y1 - y0, x1 - x0, x0, y0, key])
for p in POSES:
    a = DRAWING[p][..., 3]
    ys, xs = np.where(a > 2)
    x0, y0, x1, y1 = (
        max(xs.min() - 2, 0),
        max(ys.min() - 2, 0),
        min(xs.max() + 3, 512),
        min(ys.max() + 3, 512),
    )
    rects.append([y1 - y0, x1 - x0, x0, y0, ("rest", p)])
    LAYER["rest", p] = DRAWING[p]
rects.sort(key=lambda r: -r[0])
place = {}
shelves = []
for h, w, x0, y0, key in rects:
    for s in shelves:
        if s[1] >= h and s[2] + w + 4 <= W:
            break
    else:
        s = [sum(q[1] + 4 for q in shelves), h, 0]
        shelves.append(s)
    place[key] = (s[2], s[0], x0, y0, w, h)
    s[2] += w + 4
H = sum(q[1] + 4 for q in shelves)
H = (H + 7) // 8 * 8
atlas = np.zeros((H, W, 4), np.uint8)
for key, (ax, ay, x0, y0, w, h) in place.items():
    atlas[ay : ay + h, ax : ax + w] = LAYER[key][y0 : y0 + h, x0 : x0 + w].round().astype(np.uint8)
art = io.BytesIO()
Image.fromarray(atlas).save(art, "webp", quality=86, alpha_quality=90, method=6, exact=True)


def uv(key, p):  # world -> atlas pixels: [scale, tx, ty]
    ax, ay, x0, y0, _w, _h = place[key]
    e, x, y = PLACE[p]
    return [1 / e, ax - x0 - x / e, ay - y0 - y / e]


rounded = lambda a: np.round(np.asarray(a, float), 1).tolist()


def inside(q, o):
    x, y = q
    a, b = o, np.roll(o, -1, 0)
    c = ((a[:, 1] > y) != (b[:, 1] > y)) & (
        x < (b[:, 0] - a[:, 0]) * (y - a[:, 1]) / (b[:, 1] - a[:, 1] + 1e-12) + a[:, 0]
    )
    return c.sum() % 2 == 1


def carry(q, o):  # mean value coordinates: q as a mix of the outline's points
    d = o - q
    r = np.hypot(*d.T)
    e = np.roll(d, -1, 0)
    re = np.roll(r, -1)
    cr = d[:, 0] * e[:, 1] - d[:, 1] * e[:, 0]
    t = cr / (r * re + (d * e).sum(1) + 1e-12)
    w = (t + np.roll(t, 1)) / r
    return w / w.sum()


MESH = {}
for k in ("leafL", "leafR", "handL"):
    o = OUTLINE[k, "wow"]
    q = [(x + (9 if n % 2 else 0), y) for n, y in enumerate(range(20, 480, 16)) for x in range(70, 460, 18)]
    q = [v for v in q if inside(v, o) and np.hypot(*(o - v).T).min() > 6]
    pts = np.r_[o, np.array(q, float)]
    tri = [t for t in Delaunay(pts).simplices if inside(pts[t].mean(0), o)]
    MESH[k] = (np.array([carry(np.array(v, float), o) for v in q]), np.array(tri).ravel().tolist())
# Between standing and an emoji the waving hand passes here, round, beside the face.
v = oval(88, 328, 35, 38)
v = [q for q in v if q]
v = v[4:] + v[:4]
v = resample(np.r_[spline(v, True), spline(v, True)[:1]], STEPS * 4)
BESIDE = [rounded(v), rounded(MESH["handL"][0] @ v)]
parts = {}
for k in PARTS:
    pos = []
    for p in POSES:
        o = OUTLINE[k, p]
        n = len(o)
        if k.startswith("eye") and p != "wow":
            inner = (o + o[(-np.arange(n)) % n]) / 2  # the line from corner to corner
        elif k in MESH:
            inner = MESH[k][0] @ o
        elif k == "scarf":
            c = o.mean(0)
            inner = c + (o - c) * [0.55, 0]
        else:
            inner = np.repeat(o.mean(0)[None], n, 0)
        pos.append([rounded(world(p, o)).copy(), rounded(world(p, inner))])
    parts[k] = dict(
        pos=pos,
        **({"via": BESIDE} if k == "handL" else {}),
        **({"tri": MESH[k][1]} if k in MESH else {}),
        uv=[np.round(uv((k, p), p), 3).tolist() for p in POSES],
    )
props = {}
for k, (p, _o, piv) in PROPS.items():
    ax, ay, x0, y0, w, h = place[k, p]
    a, b = world(p, np.array([x0, y0]) - 0.5), world(p, np.array([x0 + w, y0 + h]) - 0.5)
    props[k] = {
        "pose": POSES.index(p),
        "box": rounded([*a, *b]),
        "tex": [ax, ay, ax + w, ay + h],
        "pivot": rounded(world(p, piv)),
    }
rest = {}
for p in POSES:
    ax, ay, x0, y0, w, h = place["rest", p]
    rest[p] = {
        "box": rounded([*world(p, np.array([x0, y0]) - 0.5), *world(p, np.array([x0 + w, y0 + h]) - 0.5)]),
        "tex": [ax, ay, ax + w, ay + h],
    }
rig = {
    "poses": POSES,
    "size": [W, H],
    "order": ORDER,
    "parts": parts,
    "props": props,
    "rest": [rest[p] for p in POSES],
}
rig = json.loads(json.dumps(rig, default=int))

rig_file, art_file = SITE / "morph.json", SITE / "morph.webp"
if "--check" in sys.argv:
    same = json.loads(rig_file.read_text()) == rig and art_file.read_bytes() == art.getvalue()
    sys.exit(
        None if same else "morph.json and morph.webp are not what draw.py makes. Run it without --check."
    )
rig_file.write_text(json.dumps(rig, separators=(",", ":")))
art_file.write_bytes(art.getvalue())

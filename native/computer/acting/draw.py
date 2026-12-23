"""Draw the sheets a Tendy wears over the desktop, from the drawings it wears in the window.

    python3 native/computer/acting/draw.py

Needs Pillow and NumPy. Every colour is drawn the same way, so all seven stay in step. `composed`
lists the cells, and Computer.swift plays them by their place in that list.
"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter

HERE = Path(__file__).resolve().parent
SHEETS = HERE.parents[2] / "apps/app/src/face/assets"
W, H, ACROSS = 240, 256, 5
FINE = 4
LID = (58, 40, 34, 255)
MINT, MINT_SIDE, KEY, KEY_LIT = (135, 223, 185, 255), (70, 150, 118, 255), (237, 246, 239, 255), (20, 105, 77, 255)


# Each drawing's eyes: x, y, half width, half height.
EYES_FRONT = ((71.5, 109, 8, 11), (108, 120, 10, 11))
EYES_DOWN = ((89, 100.5, 8, 11), (128.5, 107, 10, 10.5))
EYES_UP = ((90, 99, 8, 11), (129, 108.5, 10, 10.5))


def cell_of(sheet, index):
    x, y = index % 8 * W, index // 8 * H
    return sheet.crop((x, y, x + W, y + H))


def unweighted(pixels):
    """Back from colours weighted by their alpha."""
    alpha = np.maximum(pixels[..., 3:], 1e-6)
    pixels = np.concatenate([pixels[..., :3] * 255 / alpha, pixels[..., 3:]], -1)
    return Image.fromarray(np.rint(pixels).clip(0, 255).astype(np.uint8))


def pushed(image, pushes):
    """Moves soft spots of a drawing. Each push is (x, y, reach, dx, dy)."""
    pixels = np.asarray(image.convert("RGBa"), dtype=float)
    ys, xs = np.mgrid[0:H, 0:W].astype(float)
    dx, dy = np.zeros((H, W)), np.zeros((H, W))
    for x, y, reach, by_x, by_y in pushes:
        near = np.exp(-(((xs - x) ** 2 + (ys - y) ** 2) / (2 * reach**2)))
        dx += near * by_x
        dy += near * by_y
    sx, sy = np.clip(xs - dx, 0, W - 1.001), np.clip(ys - dy, 0, H - 1.001)
    x0, y0 = sx.astype(int), sy.astype(int)
    fx, fy = (sx - x0)[..., None], (sy - y0)[..., None]
    out = (pixels[y0, x0] * (1 - fx) + pixels[y0, x0 + 1] * fx) * (1 - fy) + (
        pixels[y0 + 1, x0] * (1 - fx) + pixels[y0 + 1, x0 + 1] * fx
    ) * fy
    return unweighted(out)


def squinting(image, eyes):
    """Closes both eyes into happy arcs."""
    pixels = np.asarray(image).astype(float)
    ys, xs = np.mgrid[0:H, 0:W].astype(float)
    for x, y, rx, ry in eyes:
        far = np.hypot((xs - x) / (rx + 3.5), (ys - y) / (ry + 3.5))
        ring = (far > 1.0) & (far < 1.3) & (pixels[..., 3] > 250) & (pixels[..., 0] - pixels[..., 2] > 12) & (pixels.min(-1) > 130)
        terms = np.stack([np.ones(ring.sum()), xs[ring] - x, ys[ring] - y], 1)
        inside = far < 1.12
        skin = np.stack([np.ones(inside.sum()), xs[inside] - x, ys[inside] - y], 1)
        share = np.clip((1.12 - far[inside]) / 0.16, 0, 1)[..., None]
        for channel in range(3):
            fit, *_ = np.linalg.lstsq(terms, pixels[..., channel][ring], rcond=None)
            pixels[..., channel][inside] = (pixels[..., channel][inside][..., None] * (1 - share) + (skin * fit).sum(-1)[..., None] * share)[..., 0]
    image = Image.fromarray(pixels.clip(0, 255).astype(np.uint8))
    arcs = Image.new("RGBA", (W * FINE, H * FINE), (0, 0, 0, 0))
    pen = ImageDraw.Draw(arcs)
    for x, y, rx, _ in eyes:
        points = [((x + rx * 1.05 * t) * FINE, (y + 4 - 8.5 * (1 - t * t)) * FINE) for t in np.linspace(-1, 1, 40)]
        pen.line(points, fill=LID, width=int(3.6 * FINE), joint="curve")
        for px, py in (points[0], points[-1]):
            r = 1.8 * FINE
            pen.ellipse((px - r, py - r, px + r, py + r), fill=LID)
    return Image.alpha_composite(image, arcs.resize((W, H), Image.LANCZOS))


def keyboard(lit):
    """A small mint keyboard under both hands, with the keys being hit lit."""
    big = Image.new("RGBA", (W * FINE, H * FINE), (0, 0, 0, 0))
    pen = ImageDraw.Draw(big)
    box = lambda x, y, w, h, r, fill: pen.rounded_rectangle([v * FINE for v in (x, y, x + w, y + h)], r * FINE, fill=fill)
    box(12, 187, 100, 27, 8, MINT_SIDE)
    box(12, 183, 100, 26, 8, MINT)
    for row in range(2):
        for column in range(7):
            side = "left" if column < 3 else "right"
            hit = side == lit and (column + row) % 2 == 0
            box(18 + column * 12.8, 187.5 + row * 9.2 + (1.2 if hit else 0), 10.4, 7, 2.2, KEY_LIT if hit else KEY)
    return big.rotate(-5, center=(62 * FINE, 196 * FINE), resample=Image.BICUBIC).resize((W, H), Image.LANCZOS)


def typing(sheet, lit, far, near, happy=False):
    """Both hands over the keys. `far` and `near` say how high each hand is."""
    body = pushed(cell_of(sheet, 32), [(38, 150, 17, 5, far), (78, 171, 19, 0, near)])
    if happy:
        body = squinting(body, EYES_FRONT)
    behind = Image.alpha_composite(body, keyboard(lit))
    # The hands stay over the keys.
    hands = Image.new("L", (W, H), 0)
    pen = ImageDraw.Draw(hands)
    for x, y, rx, ry in ((40, 153 + far, 22, 20), (84, 171 + near, 31, 18)):
        pen.ellipse((x - rx, y - ry, x + rx, y + ry), fill=255)
    hands = ImageChops.multiply(hands.filter(ImageFilter.GaussianBlur(1)), body.getchannel("A"))
    return Image.composite(body, behind, hands)


def composed(sheet):
    up = cell_of(sheet, 146)
    return [
        cell_of(sheet, 112),
        squinting(cell_of(sheet, 112), EYES_DOWN),
        cell_of(sheet, 122),
        pushed(up, [(48, 92, 24, -4, -5)]),
        squinting(pushed(up, [(48, 92, 26, -9, -8), (120, 70, 40, 0, 4)]), EYES_UP),
        cell_of(sheet, 132),
        typing(sheet, "left", 9, -11),
        typing(sheet, None, -2, -2),
        typing(sheet, "right", -11, 8),
        typing(sheet, "left", 9, -11, happy=True),
    ]


def main():
    for source in sorted(SHEETS.glob("tendy-*-dense.webp")):
        cells = composed(Image.open(source).convert("RGBA"))
        out = Image.new("RGBA", (W * ACROSS, H * (len(cells) // ACROSS)), (0, 0, 0, 0))
        for index, cell in enumerate(cells):
            out.paste(cell, (index % ACROSS * W, index // ACROSS * H))
        out.save(HERE / source.name.replace("-dense", ""), quality=88, method=6)


if __name__ == "__main__":
    main()

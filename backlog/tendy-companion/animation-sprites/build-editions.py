"""Write every Tendy atlas from the one base, and update the manifest.

Colours come from the app's tokens, read at build time, so an edition cannot hold a colour of its own:
    python3 -B build-editions.py
"""
from pathlib import Path
import hashlib
import json
import re
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent
REPO = ROOT.parents[2]
BASE = ROOT / "assets/base/tendy-base.png"
BUNDLE = ROOT / "bundle"
TOKENS = REPO / "dioxus/crates/tend-app/tailwind.css"
APP_ASSETS = REPO / "dioxus/crates/tend-app/assets"
APP_SCALE = 4
FRAME_H = 256
COLUMNS = 8
SKIN_AB = np.array([8.0, 12.0])
SCARF_FROM, SCARF_FULL = 14.0, 62.0
SCARF_HUE = (280.0, 310.0)
SCARF_MIN_CHROMA = 25.0
EDITIONS = (
    {"key": "canonical", "file": "tendy-canonical.png", "scarf": "indigo", "token": "--color-station-6-scarf"},
    {"key": "sage", "file": "tendy-sage.png", "scarf": "sage", "token": "--color-station-1-mark"},
    {"key": "lavender", "file": "tendy-lavender.png", "scarf": "lavender", "token": "--color-station-2-mark"},
    {"key": "ochre", "file": "tendy-ochre.png", "scarf": "ochre", "token": "--color-station-3-mark"},
    {"key": "rose", "file": "tendy-rose.png", "scarf": "rose", "token": "--color-station-4-mark"},
    {"key": "teal", "file": "tendy-teal.png", "scarf": "teal", "token": "--color-station-5-mark"},
    {"key": "berry", "file": "tendy-berry.png", "scarf": "berry", "token": "--color-station-7-mark"},
    {"key": "blue", "file": "tendy-blue.png", "scarf": "blue", "token": "--color-home-mark"},
)
_RGB_TO_XYZ = np.array([[0.4124564, 0.3575761, 0.1804375], [0.2126729, 0.7151522, 0.0721750], [0.0193339, 0.1191920, 0.9503041]])
_WHITE = np.array([0.95047, 1.0, 1.08883])


def token_values(css):
    """The light theme's value of each scarf token: the first declaration of each name."""
    values = {}
    for name, value in re.findall(r"(--color-(?:station-\d-(?:mark|scarf)|home-mark)):\s*(#[0-9a-fA-F]{6})", css):
        values.setdefault(name, value.lower())
    return values


def colour_of(edition, tokens):
    return tokens[edition["token"]]


def rgb_of(hex_colour):
    return np.array([int(hex_colour[i:i + 2], 16) for i in (1, 3, 5)], dtype=float)


def to_lab(rgb):
    c = rgb[..., :3] / 255.0
    c = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    xyz = np.einsum("ij,...j->...i", _RGB_TO_XYZ, c) / _WHITE
    f = np.where(xyz > 216 / 24389, np.cbrt(xyz), (24389 / 27 * xyz + 16) / 116)
    return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], -1)


def from_lab(lab):
    fy = (lab[..., 0] + 16) / 116
    f = np.stack([fy + lab[..., 1] / 500, fy, fy - lab[..., 2] / 200], -1)
    xyz = np.where(f ** 3 > 216 / 24389, f ** 3, (116 * f - 16) / (24389 / 27)) * _WHITE
    c = np.clip(np.einsum("ij,...j->...i", np.linalg.inv(_RGB_TO_XYZ), xyz), 0, 1)
    return np.where(c <= 0.0031308, 12.92 * c, 1.055 * c ** (1 / 2.4) - 0.055) * 255


def hue_of(lab):
    return np.degrees(np.arctan2(lab[..., 2], lab[..., 1])) % 360


def solid_scarf(rgba, lab):
    hue = hue_of(lab)
    chroma = np.hypot(lab[..., 1], lab[..., 2])
    return (rgba[..., 3] > 240) & (hue > SCARF_HUE[0]) & (hue < SCARF_HUE[1]) & (chroma > SCARF_MIN_CHROMA)


def recoloured(rgba, target_hex):
    """One pose: move the scarf to the target by how much of each pixel is scarf. Alpha is never written."""
    lab = to_lab(rgba.astype(float))
    ab = lab[..., 1:]
    source = np.median(lab[solid_scarf(rgba, lab)], axis=0)
    away = (source[1:] - SKIN_AB) / np.linalg.norm(source[1:] - SKIN_AB)
    t = np.clip((((ab - SKIN_AB) @ away) - SCARF_FROM) / (SCARF_FULL - SCARF_FROM), 0, 1)
    share = t * t * (3 - 2 * t)
    target = to_lab(rgb_of(target_hex)[None])[0]
    turn = np.arctan2(target[2], target[1]) - np.arctan2(source[2], source[1])
    scale = np.linalg.norm(target[1:]) / np.linalg.norm(source[1:])
    spin = scale * np.array([[np.cos(turn), -np.sin(turn)], [np.sin(turn), np.cos(turn)]])
    scarf_ab = (ab - (1 - share)[..., None] * SKIN_AB) / np.maximum(share, 1e-3)[..., None]
    new_ab = share[..., None] * (scarf_ab @ spin.T) + (1 - share)[..., None] * SKIN_AB
    new_l = lab[..., 0] + share * ((target[0] - source[0]) + (lab[..., 0] - source[0]) * 0.15)
    out = from_lab(np.stack([new_l, new_ab[..., 0], new_ab[..., 1]], -1))
    result = rgba.copy()
    touched = share > 0
    result[..., :3][touched] = np.clip(np.rint(out[touched]), 0, 255).astype(np.uint8)
    return result


def pose_bands(manifest):
    """Each pose's pixel rows in the atlas."""
    bands = {}
    for name, pose in manifest["poses"].items():
        rows = (pose["frames"] + COLUMNS - 1) // COLUMNS
        bands[name] = (pose["row"] * FRAME_H, (pose["row"] + rows) * FRAME_H)
    return bands


def edition_atlas(base, target_hex, bands):
    atlas = base.copy()
    for top, bottom in bands.values():
        atlas[top:bottom] = recoloured(base[top:bottom], target_hex)
    return atlas


def main():
    tokens = token_values(TOKENS.read_text())
    base = np.array(Image.open(BASE).convert("RGBA"))
    path = BUNDLE / "manifest.json"
    manifest = json.loads(path.read_text())
    bands = pose_bands(manifest)
    layout = manifest["framesmeta"]["canonical"]
    variants, framesmeta = {}, {}
    for edition in EDITIONS:
        colour = colour_of(edition, tokens)
        target = BUNDLE / edition["file"]
        atlas = Image.fromarray(edition_atlas(base, colour, bands))
        atlas.save(target, optimize=True)
        atlas.resize((atlas.width // APP_SCALE, atlas.height // APP_SCALE), Image.BOX).save(APP_ASSETS / f"tendy-{edition['scarf']}.png", optimize=True)
        variants[edition["key"]] = {
            "file": edition["file"],
            "scarf": edition["scarf"],
            "scarfColor": colour,
            "scarfToken": edition["token"],
            "sha256": hashlib.sha256(target.read_bytes()).hexdigest(),
            "nativeWidth": base.shape[1],
            "nativeHeight": base.shape[0],
            "pixelRatio": 1.0,
        }
        framesmeta[edition["key"]] = layout
        print(edition["key"], colour)
    manifest["variants"] = variants
    manifest["framesmeta"] = framesmeta
    path.write_text(json.dumps(manifest, indent=2) + "\n")


if __name__ == "__main__":
    main()

"""Cut the design pages' sprites from the sprite bundle: one still per pose for each scarf, and Home's byline mark.

The stills are the app's reduced-motion frames (dioxus/crates/tend-app/src/face/sprite.css). Motion is in
backlog/tendy-companion/animation-sprites/preview.html. Run after the editions change:
    python3 -B build-poses.py
"""
from pathlib import Path
from PIL import Image

HERE = Path(__file__).resolve().parent
BUNDLE = HERE.parents[4] / "tendy-companion/animation-sprites/bundle"
SCARVES = {"sage": "sage", "lavender": "lavender", "ochre": "ochre", "rose": "rose", "teal": "teal", "indigo": "canonical", "berry": "berry", "blue": "blue"}
FRAME = (240, 256)
STILLS = ((0, 0), (0, 9), (0, 4), (2, 18))  # (column, row) of quiet, working, attentive, presenting
OUT = (120, 128)


def frame(atlas, column, row):
    w, h = FRAME
    return atlas.crop((column * w, row * h, (column + 1) * w, (row + 1) * h))


for scarf, edition in SCARVES.items():
    atlas = Image.open(BUNDLE / f"tendy-{edition}.png").convert("RGBA")
    sheet = Image.new("RGBA", (OUT[0] * len(STILLS), OUT[1]))
    for i, (column, row) in enumerate(STILLS):
        sheet.paste(frame(atlas, column, row).resize(OUT, Image.BOX), (OUT[0] * i, 0))
    sheet.save(HERE / f"poses-{scarf}.webp", quality=90, alpha_quality=100, exact=True)
    if scarf == "blue":
        still = frame(atlas, 0, 0)
        still = still.crop(still.getbbox())
        side = max(still.height, still.width * 4 // 3)
        mark = Image.new("RGBA", (side * 3 // 4, side))
        mark.paste(still, ((mark.width - still.width) // 2, side - still.height))
        mark.resize((60, 80), Image.BOX).save(HERE / "tendy-hero.png", optimize=True)

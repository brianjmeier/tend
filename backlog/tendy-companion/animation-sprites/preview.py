"""Embed the production sprite manifest, CSS and JS in a file-compatible preview.

This module reads metadata and source text only. It never edits image pixels.
"""
from pathlib import Path
import argparse
import html
import json

ROOT = Path(__file__).resolve().parent
REPO = ROOT.parents[2]
MANIFEST = REPO / "backlog/tendy-companion/animation-sprites/bundle/manifest.json"


def build():
    payload = None
    issue = "Assets being generated"
    if MANIFEST.exists():
        try:
            payload = json.loads(MANIFEST.read_text())
            issue = ""
        except (OSError, ValueError) as error:
            issue = "Manifest could not be read: " + str(error)
    embedded = json.dumps({"manifest": payload, "issue": issue}, ensure_ascii=False).replace("<", "\\u003c")
    css = (ROOT / "preview.css").read_text()
    js = (ROOT / "preview.js").read_text().replace("</script", "<\\/script")
    doc = f"""<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Tendy animation sprites</title><style>{css}</style></head>
<body data-status="generating">
<main>
  <header class="page-header">
    <p class="eyebrow">TENDY / PRODUCTION ASSET PREVIEW</p>
    <h1>One character. Five contexts. Four poses.</h1>
    <p>Inspect lossless source rectangles inside a shared render viewport at 16, 24 and 32px markers, with a 96px enlargement.
    Physical atlas dimensions and normalized frame dimensions are shown separately. Scarf color indicates context; it does not define role, work state or authority.</p>
  </header>
  <section id="asset-status" class="notice" role="status">{html.escape(issue or "Reading embedded sprite metadata…")}</section>
  <section id="controls" class="controls" aria-label="Preview controls" hidden>
    <button id="pause-all" type="button">Pause all</button>
    <button id="replay-all" type="button">Replay all</button>
    <label>Motion<select id="motion"><option value="system">System preference</option><option value="static">Static frames</option><option value="animate">Animate preview</option></select></label>
    <label>Surface<select id="surface"><option value="checker">Transparency checker</option><option value="light">Light</option><option value="dark">Dark</option></select></label>
    <label>Context<select id="context"><option value="all">All eight</option></select></label>
    <label>Pose<select id="pose"><option value="all">All four</option></select></label>
    <span id="motion-status" class="muted"></span>
  </section>
  <section id="contract" class="contract" aria-label="Asset contract" hidden></section>
  <section id="gallery" aria-label="Five contexts and four poses"></section>
  <section id="inspection" class="inspection" aria-label="Validation results" hidden></section>
  <footer>
    <p>This page embeds metadata and preview source. Images are loaded from the production asset directory without recoloring or modifying them. A single density conversion applies to each complete atlas before display scaling; individual frames are never independently resized. Registration uses logical viewport pixels.</p>
    <p>Presenting plays once and holds its final logical frame; the other poses loop. A loop’s last logical frame may refer to its first source rectangle for a stable seam. Reduced motion defaults to the system preference and uses each pose’s declared static frame.</p>
    <p>The animation preview is independent of Tend runtime state, SDK actions, grants and conversation identity.</p>
  </footer>
</main>
<script id="sprite-data" type="application/json">{embedded}</script>
<script>{js}</script>
</body></html>
"""
    output = ROOT / "preview.html"
    output.write_text(doc)
    return {"preview": str(output), "manifest": str(MANIFEST), "embedded": payload is not None, "bytes": len(doc.encode())}


if __name__ == "__main__":
    argparse.ArgumentParser(description=__doc__).parse_args()
    print(json.dumps(build(), indent=2))

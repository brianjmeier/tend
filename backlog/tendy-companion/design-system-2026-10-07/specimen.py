"""Design-canvas authoring helpers. No Tend application imports or runtime."""
from pathlib import Path
import base64
import html
import json

ROOT = Path(__file__).parent
REPO = ROOT.parents[2]

def esc(value):
    return html.escape(str(value), quote=True)

def icon(name="chevron-right", size=16):
    path = ROOT / "assets/icons.json"
    icons = json.loads(path.read_text()) if path.exists() else {}
    value = icons.get(name, "")
    return f'<span class="icon" style="--icon-size:{size}px" aria-hidden="true">{value}</span>' if value else ""

def avatar(size=24, hue="canonical", label="Tendy"):
    family=" context-asset" if hue in ("sage","lavender","ochre","rose") else ""
    return f'<span role="img" aria-label="{esc(label)}" class="tendy{family} {esc(hue)}" style="--marker:{size}px"></span>'

def chip(label, tone="neutral"):
    return f'<span class="chip {esc(tone)}">{esc(label)}</span>'

def state(label, tone=""):
    word=str(label).lower()
    tone = tone or {"working":"green", "settled":"green", "queued":"green", "reported":"green", "ready":"green", "needs you":"amber", "stopping":"neutral", "lost":"red", "broken":"red", "failed":"red", "refused":"red"}.get(word, "neutral")
    mark=icon('check',12) if word=='returned' else '' if word in ('resting','gone','idle') else '<span class="dot hollow"></span>' if word in ('queued','stopping') else '<span class="dot"></span>'
    return f'<span class="state {esc(tone)}">{mark}{esc(label)}</span>'

def button(label, tone="primary", icon_name="", disabled=False, busy=False, size="comfortable"):
    glyph = icon(icon_name) if icon_name else ""
    attrs = ' aria-disabled="true"' if disabled else ""
    return f'<button type="button" class="press {esc(tone)} {esc(size)}{" busy" if busy else ""}"{attrs}>{glyph}{esc(label)}{"<span class=busy-dot></span>" if busy else ""}</button>'

def actions(*items):
    return '<div class="actions">' + ''.join(items) + '</div>'

def field(label, value="", kind="text", reason="", placeholder="", multiline=False):
    if multiline:
        control = f'<textarea aria-label="{esc(label)}">{esc(value)}</textarea>'
    else:
        control = f'<input type="{esc(kind)}" aria-label="{esc(label)}" value="{esc(value)}" placeholder="{esc(placeholder)}">'
    return f'<label class="field"><span>{esc(label)}</span>{control}{f"<small>{esc(reason)}</small>" if reason else ""}</label>'

def select(label, options, selected=""):
    opts=''.join(f'<option{" selected" if x==selected else ""}>{esc(x)}</option>' for x in options)
    return f'<label class="field"><span>{esc(label)}</span><select aria-label="{esc(label)}">{opts}</select></label>'

def switch(label, checked=False, reason=""):
    return f'<label class="switch"><input type="checkbox" role="switch"{" checked" if checked else ""}><span>{esc(label)}</span>{f"<small>{esc(reason)}</small>" if reason else ""}</label>'

def row(title, subtitle="", status="", buttons="", chips=(), selected=False, leading="", tail="", indent=0):
    tags=''.join(chip(x) if isinstance(x,str) else chip(*x) for x in chips)
    return f'<div class="row{" selected" if selected else ""}" style="--indent:{indent}px">{f"<span class=leading>{leading}</span>" if leading else ""}<div class="row-main"><strong>{esc(title)}</strong>{f"<span class=row-sub>{esc(subtitle)}</span>" if subtitle else ""}{f"<div class=chips>{tags}</div>" if tags else ""}</div>{state(status) if status else ""}{f"<span class=muted>{esc(tail)}</span>" if tail else ""}{buttons}</div>'

def plate(title, body, count="", controls="", facts=""):
    return f'<div class="plate"><header>{icon("chevron-down",14)}<strong>{esc(title)}</strong>{f"<span class=muted>{esc(count)}</span>" if count else ""}<span class=spacer></span>{controls}</header>{f"<p class=muted>{esc(facts)}</p>" if facts else ""}{body}</div>'

def notice(title, text="", tone="warning", controls="", source=""):
    return f'<div class="notice {esc(tone)}">{icon("triangle-alert" if tone!="info" else "info")}<div>{f"<small>{esc(source)}</small>" if source else ""}<strong>{esc(title)}</strong>{f"<p>{esc(text)}</p>" if text else ""}</div>{controls}</div>'

def empty(title, text="", controls=""):
    return f'<div class="empty">{icon("circle-dashed",24)}<strong>{esc(title)}</strong>{f"<p>{esc(text)}</p>" if text else ""}{controls}</div>'

def menu(items):
    content=[]
    for item in items:
        if isinstance(item,str): item={"label":item}
        label=item.get("label","")
        if item.get("separator"):
            content.append('<hr>');continue
        disabled=' aria-disabled="true"' if item.get('disabled') else ''
        checked=icon('check') if item.get('checked') else '<span class="menu-check"></span>'
        reason=f'<small>{esc(item["reason"])}</small>' if item.get('reason') else ''
        key=f'<kbd>{esc(item["key"])}</kbd>' if item.get('key') else ''
        content.append(f'<button class="menu-row {esc(item.get("tone",""))}" type="button"{disabled}>{checked}<span>{esc(label)}{reason}</span><span class="spacer"></span>{key}</button>')
    return '<div class="menu">'+''.join(content)+'</div>'

def prose(text):
    return f'<p class="prose">{esc(text)}</p>'

def sample(label, body, note="", full=False):
    return f'<article class="sample{" full" if full else ""}"><div class="sample-label">{esc(label)}</div><div class="product">{body}</div>{f"<p class=sample-note>{esc(note)}</p>" if note else ""}</article>'

def section(title, names, body, note="", columns=2):
    names=[names] if isinstance(names,str) else names
    components=''.join(f'<code>{esc(x)}</code>' for x in names)
    return f'<section class="spec-section"><div class="section-head"><h2>{esc(title)}</h2><div class="component-names">{components}</div>{f"<p>{esc(note)}</p>" if note else ""}</div><div class="samples columns-{columns}">{body}</div></section>'

def codeblock(text):
    return f'<pre class="code"><code>{esc(text)}</code></pre>'

def source_image(path, alt, cls="reference-image"):
    data=base64.b64encode(Path(path).read_bytes()).decode()
    mime="image/png" if str(path).endswith(".png") else "image/jpeg"
    return f'<img class="{esc(cls)}" src="data:{mime};base64,{data}" alt="{esc(alt)}">'

def write_board(filename, title, intro, sections, hue="sage", public_names=(), source_paths=(), width=1600):
    css=(ROOT/'canvas.css').read_text()
    fonts=REPO/'packages/renderer/public/fonts'
    for key,name in [('GEIST','geist-latin.woff2'),('CAVEAT','caveat-latin.woff2')]:
        css=css.replace('__'+key+'__',base64.b64encode((fonts/name).read_bytes()).decode())
    css=css.replace('url(data:image/png;base64,__TENDY__)',"url('../assets/tendy.png')")
    css=css.replace('url(data:image/png;base64,__TENDY_COLORS__)',"url('../assets/tendy-colors.png')")
    rows=''.join(f'<li>{esc(x)}</li>' for x in source_paths)
    body=f'<main class="board {esc(hue)}" data-board="{esc(filename)}"><header class="board-head"><div class="eyebrow">TEND / TENDY COMPONENT SYSTEM · 7 OCT 2026</div><h1>{esc(title)}</h1><p>{esc(intro)}</p><div class="scope">Design specimens · source-grounded content · application code unchanged</div></header>{sections}<footer><h3>Source coverage</h3><ul class="sources">{rows}</ul><p>Design-only translation. Labels, state examples and controls describe their existing owners; this canvas does not execute workflow actions.</p></footer></main>'
    doc=f'<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>{esc(title)} · Tend</title><style>{css}</style></head><body>{body}</body></html>'
    (ROOT/'screens'/filename).write_text(doc)
    return {"filename":filename,"title":title,"width":width,"section_count":sections.count('class="spec-section"'),"public_names":list(public_names),"source_paths":list(source_paths),"bytes":len(doc.encode())}

export const PAGE_KIT_CLASSES = [
  "tend-callout",
  "tend-grid",
  "tend-pair",
  "tend-figure",
  "tend-chip",
  "tend-table",
  "tend-diagram",
] as const

export const PAGE_KIT_TONES = ["is-good", "is-warn", "is-bad"] as const

const mono = "ui-monospace,SFMono-Regular,Menlo,monospace"

export const PAGE_KIT_STYLE = [
  `:where(body){padding:24px 32px 28px;font:15px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif}`,
  `:where(body>:first-child){margin-top:0}`,
  `:where(body>:last-child){margin-bottom:0}`,
  `:where(h1,h2,h3){line-height:1.2;text-wrap:balance}`,
  `:where(code,pre,kbd){font-family:${mono};font-size:.9em}`,
  `:where(pre){background:var(--tend-card);border:1px solid var(--tend-line);border-radius:8px;padding:10px 12px;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.45}`,
  `:where(.tend-callout){border:1px solid var(--tend-line-strong);border-radius:8px;padding:10px 14px;margin:12px 0;background:var(--tend-card)}`,
  `:where(.tend-callout.is-good){border-color:var(--tend-green)}`,
  `:where(.tend-callout.is-warn){border-color:var(--tend-amber)}`,
  `:where(.tend-callout.is-bad){border-color:var(--tend-red);background:var(--tend-red-wash)}`,
  `:where(.tend-grid){display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:12px;margin:12px 0}`,
  `:where(.tend-grid>*){min-width:0}`,
  `:where(.tend-pair){display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:12px;margin:12px 0}`,
  `:where(.tend-pair>*){min-width:0;border:1px solid var(--tend-line);border-radius:8px;padding:10px 12px}`,
  `:where(.tend-pair>[data-label])::before{content:attr(data-label);display:block;font:600 11px/1 ${mono};letter-spacing:.08em;text-transform:uppercase;color:var(--tend-muted);margin-bottom:8px}`,
  `:where(.tend-figure){margin:16px 0}`,
  `:where(.tend-figure>figcaption){color:var(--tend-muted);font-size:13px;margin-top:6px}`,
  `:where(.tend-figure svg,.tend-diagram svg){display:block;max-width:100%;height:auto;margin:0 auto}`,
  `:where(.tend-chip){display:inline-block;border:1px solid var(--tend-line-strong);border-radius:999px;padding:1px 8px;font-size:12px;line-height:1.5;white-space:nowrap}`,
  `:where(.tend-chip.is-good){border-color:var(--tend-green);color:var(--tend-green)}`,
  `:where(.tend-chip.is-warn){border-color:var(--tend-amber);color:var(--tend-warning-text)}`,
  `:where(.tend-chip.is-bad){border-color:var(--tend-red);color:var(--tend-red)}`,
  `:where(.tend-table){width:100%;border-collapse:collapse;margin:12px 0;font-variant-numeric:tabular-nums}`,
  `:where(.tend-table th,.tend-table td){border:1px solid var(--tend-line);padding:6px 10px;text-align:left;vertical-align:top}`,
  `:where(.tend-table th){background:var(--tend-card)}`,
  `:where(.tend-diagram){margin:16px 0}`,
  `:where(.tend-diagram[data-tend-diagram-error]){color:var(--tend-red);font-family:${mono};font-size:13px;white-space:pre-wrap}`,
].join("")

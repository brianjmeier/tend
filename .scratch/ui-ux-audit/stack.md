# UI/UX tooling stack — research for Tend (Aug 2026)

Curated from live web research. Scope: Tauri 2 + React 19 + Tailwind v4 desktop
app; dense workflow/agent-monitoring surface with embedded terminals.

## 1. Component primitives

- **shadcn/ui (Base UI flavor)** — copy-in model matches Tend's droppable
  `tend/ui` kit philosophy exactly. React 19 + Tailwind v4 `@theme` supported;
  you own every pixel. Verdict: **fit**.
- **Base UI (MUI)** — stable v1.0 since Dec 2025, the actively maintained
  primitive layer (core Radix engineers moved there; Radix is maintenance-mode).
  Verdict: **fit** for any new primitive need (menus, popovers, tooltips).
- **Ark UI** — state-machine components (zag.js), strong a11y. Smaller
  ecosystem. Verdict: backup.
- **TanStack Virtual** — for dense session/card lists if region interiors get
  long. Verdict: adopt when a list profile says so, not before.

## 2. Tiling / window-layout engines (prior art for the mux prototype)

Chosen approach is custom CSS grid + FLIP (no dependency), but these are the
reference points:

- **dockview** — MIT core, tabs + split panes + drag-between-tiles + layout
  persistence. Most complete mux model. Enterprise tier only adds niceties.
- **flexlayout-react** — MIT, tabsets/splits, JSON layout model, React 19 OK.
- **react-mosaic** — Apache-2.0, revived v7 (Mar 2026, React 16–19), simplest
  binary-split JSON tree.
- **react-resizable-panels** — only splitters, not a tiling WM. Complement.

Lesson from all four: fixed N×M grids don't need a docking engine — docking
engines pay off when users rearrange freely. Tend's "earned sizing" law argues
for the custom grid.

## 3. GNOME-style overview (expose) on the web

No turnkey library. Proven recipe:

- Live DOM + CSS `transform: scale()` — views stay live, GPU-composited;
  remap pointer coordinates by the scale factor.
- FLIP animation between layout and overview (GSAP Flip is the canonical
  implementation; Tend already has hand-rolled FLIP in `App.tsx` captureMorph).
- Static thumbnails (`html-to-image`, `modern-screenshot`) only if tile count
  makes live DOM heavy — not needed ≤ 64 tiles.
- Crib references: React Flow `MiniMap`, tldraw zoom-to-fit, `anvaka/panzoom`.

## 4. Visual QA / design analysis

- **Playwright screenshot assertions** — zero-cost baseline, Tauri-webview
  friendly, per-element + full-page with tolerances.
- **Argos** (self-hosted OSS) or **Percy** (SaaS; shipped an AI Visual Review
  Agent in late 2025 that triages diffs) for review workflow at scale.
- **@axe-core/playwright** — a11y audit in CI. Boring, correct.
- **Style Dictionary v4** — DTCG tokens → Tailwind v4 `@theme inline`, if we
  ever want tokens-as-data. Tend's tokens already live in `@theme`, so this is
  optional plumbing.

## 5. AI image editing for controlled UI tweaks

- **GPT Image 1.5 via Codex CLI** — selected path (subscription). Editing-focus
  model, precise localized edits preserving composition.
- Fallbacks: Nano Banana Pro (Gemini 3 Pro Image; best text fidelity,
  ~$0.08–0.24/edit), Flux Kontext via fal.ai (~$0.04/edit, open weights).
- Key technique: feed the real screenshot + a restrained instruction
  ("keep palette/typography/layout; only change X"). Edit models preserve
  layout far better than text-to-image regeneration.

## 6. AI design feedback services

- **v0** — strongest React+Tailwind generator, output maps onto shadcn-style
  code. Useful for ideation, not for Tend's frozen selectors.
- **Google Stitch** — free exploration surface (550 gens/mo).
- Percy's Visual Review Agent — "AI reviews screenshots" is being absorbed into
  visual-testing platforms.

## Recommended stack for Tend

- **Build**: keep the custom kit; add Base UI primitives only if a new
  component class demands it. Mux workspace = custom CSS grid + FLIP.
- **Review**: Playwright screenshot baselines per fixture state; axe in CI.
- **Iterate**: GPT Image edits on real screenshots → ranked proposal list →
  hand-implemented CSS/component changes against the frozen selectors.

# 18 — The context view library: a context can own its own view

Type: task
Status: claimed

## Question

Implement ticket 17's **round-two** design (Brian, 2026-08-02: "FULL
LIBERTY!"): a context may ship its own React view for its region's interior,
composed from Tend's existing primitives exposed as `Tend.<Component>` plus
anything the author writes themselves; the current rendering is the default
view; the wire carries dumb uncapped JSON. And retire `presentation.text`.

Ticket 17's `## Answer` is authoritative where anything here is thinner.

## The one governing rule

Brian, verbatim: *"The context just allows the user to render whatever and
the Tend SDK provides the primities."* Nothing in core code, comments, or
copy is named for a workflow. Examples may speak workflow words; core may
not (`core-imports.test.ts` stands).

## Spec

### 1. `tend.view.tsx`

- Lives in the context directory beside `tend.context.ts` (naming family of
  `tend.builder.ts`). Default-exports a React component.
- **Absent → the default view, byte-for-byte today's rendering.** The default
  view must itself be built from the exported library components (parity by
  construction, not duplication).
- **Crash → an error boundary catches, the region falls back to the default
  view, and the region's issue rail says so honestly** (first line of the
  error, labeled — the ticket-10 pattern). Report the exact user-facing
  sentence verbatim for veto.
- Reloads live on fingerprint change, like context behavior does.

### 2. The `tend/ui` library (`Tend.<Component>`)

Session anatomy — `SessionCard` is the batteries-included row; its parts are
exported so an author can rebuild the row without losing any piece's honesty:
`SessionList`, `SessionCard` (slot: `trailing`), `SessionTitle`, `AgentLine`
(read-only, always the hand voice), `SessionState` (quiet print or living
stamp — Tend's derived truth), `SessionActions` (reply/rename/archive/revive,
wired to the daemon).

Region furniture: `RegionTitle`, `StatusNote`, `EmptyState`.

Authored content & interaction: `PresentationStrip`, `Artifact` (by id),
`Board` (renders only when the board is on, nothing otherwise),
`ActionButton`, `TextInput`, `Select`, `Checkbox` (the strip's form family as
direct JSX, bindable to action dispatch).

Atoms & hooks: `Chip` (four tones), `Stamp`, `useContextView()` →
`{ name, sessions, presentation, data, issue, boardEnabled }` (live,
re-renders on snapshot), `useActions()` → `dispatch(actionId, data)`.

**Deliberate absence: no `Tend.Handwritten`** — the hand voice is the
agent's alone (ticket 15); authors get print and the tone palette. The
design tokens are already CSS variables; authors may write any JSX/HTML/CSS
and their own components — the library is furniture, not a wall.

Behavior lives in components, not layout: `SessionCard`'s click-to-open,
revive, archive work wherever the author places it. A view that renders no
card for a session simply doesn't show it in the region — windows, search
and the canvas still know the session.

### 3. The data channel

- `setPresentation({ data })` — arbitrary JSON, **no byte cap** (Brian:
  "remove the cap"). Replaced wholesale per publish, memory-only, rides the
  snapshot to every home. The view reads it from `useContextView().data`.
- **Retire `presentation.text`** on both sides: schema, storage, wire,
  daemon decoders, the renderer's exact-keys decode in `canvas-stream.ts`,
  and every test pinning it. No legacy shims.

### 4. The loader

- The daemon bundles `tend.view.tsx` per fingerprint with the existing
  bundling machinery, **browser-target**, with `react`, `react-dom` and
  `tend/ui` external — the renderer's React is THE React, provided at import
  time.
- Served over the existing daemon socket (a GET route). **If a new route is
  added, the uds.rs allowlist arm is the known shipped-bug hotspot** — add
  the arm + fixture and run the full Rust gates.
- The renderer imports the compiled module per context inside the error
  boundary; a fingerprint change swaps it live. Mind the webview CSP — if
  dynamic import needs a CSP adjustment in tauri.conf.json, make it narrowly
  and say so in the report.
- `scripts/install-context-types.ts` grows the `tend/ui` declarations so the
  author's editor autocompletes the library (react types ride along).

### 5. Example (preferred, userland)

One example context adopting a custom view — grouping its sessions from
`data` and putting a `Chip` in a card's `trailing` slot — as the proof the
seam holds and the copyable material.

## Tests

Loader: absent → default view; present → custom renders; throwing view →
default + labeled issue; fingerprint change swaps live. Default-view parity
by construction (the default view IS library components; pin with the
existing App tests, updated not duplicated). Data: round-trips through both
decoders, large payload passes (no cap), `presentation.text` gone from both
sides. Library: `SessionCard` actions dispatch from inside a custom view;
`Board` renders nothing when the flag is off; `AgentLine` keeps the hand
class. Types: the example view typechecks in the examples project; the
generated `~/.config/tend` tree typechecks a view using `tend/ui`.

## Gates

`bun test` 0 fail (never chase totals; one hung file poisons later files) ·
`bun run check-types` all three projects · if `src-tauri/` is touched (new
route): `bun run build:sidecar && bun run build` + `cargo test` from
`src-tauri/` (110 today).

## Out of scope

Canvas-level views (regions composed by the user) — the natural second step,
explicitly not here. Intake and the floating windows stay chrome. No
persistence of `data`.

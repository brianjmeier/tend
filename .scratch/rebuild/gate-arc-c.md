# Between-arcs gate — Arc C

Status: resolved
Rule: `spec.md` "The between-arcs gate". Test-first repair tranches,
fresh simplification after each repair, and independent adversarial review over
the frozen `c82b575d..working-tree` diff.

## Outcome

Arc C is closed at **GO: 0 MUST / 0 SHOULD / 0 NOTE**. The final independent
report is `/private/tmp/tend-arc-c-atomic-final-go-review.md`. It re-proved the
whole Arc-C surface, including exact-target explicit reload, atomic retained
receipts, renderer presentation fencing, target-faithful code/view graphs,
retirable terminal operations, lifecycle drainage, prototype-safe dynamic
keys, the generated SDK/types contract, and droppable source.

## Root verification — 2026-08-04

- `bun test`: **591 passed / 0 failed** across 34 files. The root run reported
  2,443 `expect()` calls; polling makes that telemetry timing-sensitive.
- `bun run check-types`: core and UI TypeScript projects clean.
- `bun run build:sidecar && bun run build`: sidecar compiled; Vite transformed
  1,803 modules. The existing 612.01 kB chunk-size advisory is unchanged.
- `cargo test`: **63 passed / 0 failed**, plus clean main and doc-test targets.
- `git diff --check c82b575d`: clean.
- Exact-copy audit: `Reload all contexts`, both approved timeout sentences,
  the empty-pending refusal, and retired-adapter diagnostics remain exact; both
  retired product sentences remain absent.

## Root browser smoke

URL: `http://127.0.0.1:5173/visual.html?state=pending` and its
`pending-dark` twin.

- Light and dark at 1440×900, plus light at the supported 720×900 responsive
  width.
- Before click, the old pair remains operable. After click, the sole global
  action is disabled and the one targeted interior is `inert` and
  `aria-busy="true"`; its controls leave the accessibility tree.
- Keyboard focus skips both the disabled reload action and the inert interior.
- Visible text, accessible name, and title are exactly `Reload all contexts`.
- Zero horizontal overflow, zero page errors, and no application console
  warnings/errors. Vite connection and React development-info lines only.
- Screenshots:
  `/tmp/agent-browser-smoke/tend-arc-c/pending-light-inert-1440x900.png`,
  `/tmp/agent-browser-smoke/tend-arc-c/pending-dark-inert-1440x900.png`, and
  `/tmp/agent-browser-smoke/tend-arc-c/pending-light-inert-720x900.png`.

## Custody

Gate verification did not read or write `~/.config/tend/`, perform cutover,
push, or start Arc D. Branch and pre-commit HEAD remained
`claude/fresh-canvas` / `c82b575dd41c8efcf703ca8a645ee631f019c3a7`.
The concurrently added untracked `HANDOFF.md` is unrelated, was preserved
untouched, and is excluded from Arc C's explicit-path commit.

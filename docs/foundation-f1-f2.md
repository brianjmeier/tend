# Foundation F1 and F2: tokens, dark mode and the kit

Date: 2026-10-09
Status: plan for Brian's review. Parent: [station foundation](station-foundation.md).

Brian, 2026-10-09: the foundation is too big to build in one go while Tend stays
in daily use. F1 (tokens) and F2 (kit) ship first, slowly, and the program
**pauses after F2** until Brian has lived with the result. Dark mode and an
accessibility and quality audit are part of both layers, not a later pass.

The review lens is the design-fieldnotes library Brian built from Kole Jain's
channel ([backlog/ui-audit-2026-10-04/design-fieldnotes](../backlog/ui-audit-2026-10-04/design-fieldnotes/AGENTS.md)):
its skills shape the decisions and its checks are the gates.

## Where the tree stands

Facts from main at `f9ddde167`.

- **One token sheet.** `packages/kit/src/design-system.css` holds the Tailwind v4
  `@theme` roles (L46–78) and a dark block (L251–283); `tokens.ts` mirrors it.
  Station views carry no tokens: `station-view-styles.ts` strips `:root` and
  views read the host's `var(--color-*)` at runtime, so a value change reaches
  every station without touching station code.
- **Almost no colour debt.** No Tailwind palette classes anywhere; no literal
  colours in station code. The strays: `packages/boards/src/board-svg.ts` (the
  agent's board image, light-only literals), the mobile bootstrap's own token
  copy (`apps/mobile/bootstrap/index.html:11-31`), a stale `theme-color`
  (`apps/mobile/web/index.html:10`), Mermaid fallbacks in
  `mermaid-text-contrast.ts`, and two SVG `#000` fills.
- **Dark mode exists but leaks.** Appearance is `light | dark | system`, set on
  `data-appearance` by the renderer and the mobile launcher. Isolated station
  frames (`apps/mobile/web/src/isolated-view.tsx`) receive no appearance and
  render light only.
- **The approved palette is light-first.** `canvas.css` gives full light roles
  and a partial dark proposal (surface, ink, muted, lines, control, plum,
  status). It has no dark paper, no dark context accents or washes, no dark
  focus colour and no dark notices.
- **Gates cover some pairs, not all.** `tokens.test.ts` and
  `design-system.test.ts` hold muted/faint, status and board colours at AA in
  both themes, and pin the palette to the frozen `docs/redesign/design/tokens.ts`.
  Nothing checks ink on paper, text on washes and chips, the focus ring, or
  control background/foreground beyond accent-foreground.
- **Accessibility tooling.** Testing Library role queries are everywhere and
  Playwright is installed; axe-core is not. The visual harness renders `kit`
  and `kit-dark` from `KitSheet.tsx` and compares computed styles, not pixels.
- **Focus and motion.** Most focus styling goes through `FOCUS_RING`
  (`primitives.tsx:12-13`); reduced motion is handled in `screen.ts` and a few
  components.

## What "done" means for every slice

Each PR in F1 and F2 meets the same bar, taken from the fieldnotes checks:

| Check | Bar | How it is proven |
| --- | --- | --- |
| [Colour in its role](../backlog/ui-audit-2026-10-04/design-fieldnotes/checks/color-contrast.md) | Text 4.5:1, large text 3:1, control boundaries, focus ring and state indicators 3:1, in light and dark, after washes and overlays are composited | A pair matrix in `tokens.test.ts` that enumerates every role pair the kit draws |
| [Focus follows the interaction](../backlog/ui-audit-2026-10-04/design-fieldnotes/checks/keyboard-focus.md) | Every action reachable and visibly focused; overlays take focus, close on Escape and return it | Testing Library tests per family, plus one recorded keyboard pass over the kit sheet |
| [Semantics match pixels](../backlog/ui-audit-2026-10-04/design-fieldnotes/checks/semantic-accessibility.md) | No automated violations on the kit sheet in both themes, with menus, dialogs and errors open | axe on the visual harness through `@axe-core/playwright` |
| [Complete state model](../backlog/ui-audit-2026-10-04/design-fieldnotes/checks/state-matrix.md) | Default, hover, focus, pressed, disabled with its reason, pending, empty, error, long content — the states the component can actually enter | One kit-sheet section per family showing each state in both themes |
| [Quiet motion](../backlog/ui-audit-2026-10-04/design-fieldnotes/checks/motion-states.md) | The result reads the same with reduced motion; no overlap on rapid repeats | Component-level `prefers-reduced-motion` rules and a harness run with it emulated |
| [Real content](../backlog/ui-audit-2026-10-04/design-fieldnotes/checks/responsive-content.md) | Usable at 320, 768 and 1440 px and at 200% zoom; 44 px targets on touch | Harness screenshots at the three widths, light and dark, attached to the PR |

The review of each PR reads it through the matching fieldnotes skills —
[semantic colour](../backlog/ui-audit-2026-10-04/design-fieldnotes/skills/semantic-color/SKILL.md),
[relative emphasis](../backlog/ui-audit-2026-10-04/design-fieldnotes/skills/relative-emphasis/SKILL.md),
[density](../backlog/ui-audit-2026-10-04/design-fieldnotes/skills/density-recognition/SKILL.md),
[alignment](../backlog/ui-audit-2026-10-04/design-fieldnotes/skills/alignment-structure/SKILL.md),
[typography](../backlog/ui-audit-2026-10-04/design-fieldnotes/skills/typographic-roles/SKILL.md),
[component states](../backlog/ui-audit-2026-10-04/design-fieldnotes/skills/component-states/SKILL.md)
and [platform grammar](../backlog/ui-audit-2026-10-04/design-fieldnotes/skills/platform-grammar/SKILL.md) —
and says which mechanism it changed and what evidence would prove it wrong.

## F1 — Tokens, light and dark

Order matters: names first with today's values, then a measured audit, then
the value flip in one release. Nothing looks different until F1-D.

### F1-A · Baseline audit

No code change. Run the six checks against today's kit in both themes and
record the result: every role pair's contrast, the keyboard pass, the state
coverage per family, reduced-motion behaviour, the three widths and 200% zoom.
The report is the "before" every later slice is compared with, and its
failures become F2 work items.

### F1-B · The dark palette, designed

Map dark independently, never by inverting light
([semantic colour](../backlog/ui-audit-2026-10-04/design-fieldnotes/skills/semantic-color/SKILL.md)).
Start from the canvas proposal (surface `#2a272e`, ink `#f0ebf2`, muted
`#c2b9cb`, control `#66516f`, plum `#eee3f3`) and fill every missing role:
paper, raised surfaces, lines, focus, selection, the four context accents and
their washes, status washes, notices, diff and terminal. Render both themes
side by side as one specimen board beside the existing canvases, with the pair
matrix printed under it. Brian approves the board before F1-D.

### F1-C · Role names and gates, no visual change

- Add the roles the new language needs — `control`, `control-hover`,
  `control-ink`, `focus`, `selection`, `accent-{sage,lavender,ochre,rose}`
  with `-wash` and `-text`, `notice-{info,warning,error}` — aliased to today's
  values, beside the existing roles. Retired names keep the existing
  `RETIRED_TOKENS` bridge so a renderer and a daemon from different builds
  still render.
- Replace the frozen-reference pin with the pair matrix: every text, control
  and indicator pair the kit draws, both themes, at the bars above.
- Remove the copies that would not follow a swap: the mobile bootstrap reads the
  generated tokens; `theme-color` follows appearance; `board-svg.ts` takes the
  board palette; isolated frames receive the appearance (today's dark-mode bug).
- Correct `docs/design-system.md`, which still says views embed tokens.

### F1-D · The flip

One release changes light and dark values together across renderer, daemon and
mobile (synchronized build IDs under the release contract). The board palette
is retuned against the new paper and re-passes its ΔE and contrast rules; the
Mermaid theme follows. Selection stops using the canvas's inset plum bar
(retired app-wide) and becomes a selection fill with the state dot. Evidence:
the kit sheet and four station screens at three widths, light and dark, before
and after. Brian lives with it before F2 starts.

### F1-E · Station accent

`defineStation({ accent: "sage" | "lavender" | "ochre" | "rose" })`: core owns
the palette, the station picks. A station without one renders neutral. It is a
new SDK field, so it is presented to Brian before it ships.

## F2 — The kit, family by family

One PR per family, in this order, each meeting the bar above. A family is done
when its kit-sheet section shows every real state in both themes and its
canvas board's specimens are matched.

| # | Family | Kit modules | Canvas board |
| --- | --- | --- | --- |
| F2-1 | Controls | `primitives.tsx`, `icons.tsx`, `tip.tsx`, switch and segmented in `view.tsx` | 01 Controls |
| F2-2 | Rows, navigation and shell | `rows.tsx`, `panes.tsx`, `regions.tsx`, `carry.tsx`, renderer shell and settings | 02 Navigation and rows, 10 Shell |
| F2-3 | Menus and feedback | `overlays.tsx`, `menu-button.tsx`, `program-menu.tsx`, `provider-model-menu.tsx` | 04 Menus and feedback |
| F2-4 | Forms and settings | `intake.tsx`, `station-settings.tsx`, `secret-field.tsx`, `request-list.tsx` | 05 Forms and settings |
| F2-5 | Conversation | `chat.tsx`, `conversation.tsx` | 03 Conversation |
| F2-6 | Files and evidence | `file-editor.tsx`, `markdown-preview.tsx`, `code-preview.tsx` | 06 Programs and files |
| F2-7 | Board chrome and time | `board.tsx`, `loader.tsx`, `time-left.tsx`, `time-rail.tsx` | 07 Boards and time |
| F2-8 | States and density | empty, loading, refused and partial states across the families; touch rhythm | 09 States and density |
| F2-9 | Catalogue | generated from kit exports and the specimen manifest; coverage ledger against the 96 families | 20 Coverage |

The companion (board 08) is F6 and the station boards (11–18) are ports; both
wait for after the pause.

## The pause

After F2-9: Brian uses Tend with the new language for as long as he wants. The
checkpoint reviews the F1-A baseline against the final audit, the open F2 work
items and what daily use surfaced, then decides whether F3 starts.

## Decisions

| Question | Answer |
| --- | --- |
| Automate the semantic check with axe | Yes (Brian, 2026-10-09): add `@axe-core/playwright` as a dev dependency |
| How the flip ships | All at once in one release; the previous alpha is the rollback |
| Dark palette | Open: review the specimen board, both themes on real UI, with the measured pair matrix |
| Board accent | Open: four options drawn on the new paper — indigo, plum, the station's colour, ink first |
| Type scale | Open: today's scale and the canvases' 14/1.5 side by side |

The specimen review already surfaced two failures in the approved light values:
placeholder text `#867b8a` measured 4.00:1 and the input border `#c7bccf`
1.81:1. The specimens carry the fix — placeholder `#766b7e` (4.99:1) and a
control-edge role `input-line` `#958aa0` (3.25:1) — and F1-C adopts it.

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
paper, raised surfaces, lines, focus, selection, the station colours and
their washes, status washes, notices, diff and terminal. Render both themes
side by side as one specimen board beside the existing canvases, with the pair
matrix printed under it. Brian approves the board before F1-D.

### F1-C · Role names and gates, no visual change

Done 2026-10-09: see [after F1-C](../backlog/station-foundation/f1a-baseline/README.md#after-f1-c-2026-10-09).


- Add the roles the new language needs — `control`, `control-hover`,
  `control-ink`, `focus`, `selection`, `station-{1…6}`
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

Done 2026-10-10: see [after F1-D](../backlog/station-foundation/f1a-baseline/README.md#after-f1-d-the-switch-2026-10-10).

One release changes light and dark values together across renderer, daemon and
mobile (synchronized build IDs under the release contract). The board palette
is retuned against the new paper and re-passes its ΔE and contrast rules; the
Mermaid theme follows. Selection stops using the canvas's inset plum bar
(retired app-wide) and becomes a selection fill with the state dot. Evidence:
the kit sheet and four station screens at three widths, light and dark, before
and after. Brian lives with it before F2 starts.

### F1-E · Station colours work like labels

Brian, 2026-10-09: people pick their own stations, so no station owns a colour
and none is hardcoded. Tend keeps six palette slots and gives each station one
deterministically, the way labels get theirs.

Decided (option D, 2026-10-09): **each slot is a shape and a colour.** Colour
alone failed two tests — simulated, sage≈rose (ΔE 10) and sage≈ochre (ΔE 12)
for red-green colour blindness and ochre≈rose (ΔE 5) for blue-yellow, and for
Brian the muted lavender sank into the plum-tinted dark sidebar. The shape
carries identity; the colour adds association; the station's name always sits
beside both.

| Slot | Shape | Mark light | Mark dark |
| --- | --- | --- | --- |
| 1 | circle | `#668644` | `#a2c580` |
| 2 | square | `#7a6fb1` | `#b6adf3` |
| 3 | triangle | `#9d712d` | `#ddae6c` |
| 4 | diamond | `#ac606d` | `#ef9ca9` |
| 5 | hexagon | `#238b8b` | `#5ecbcb` |
| 6 | ring | `#4943af` | `#907ffb` |

Marks are at least 4.06:1 on light paper and 4.91:1 on dark. Slot 6's sprite
scarf is its own token, `#655bda`, 5.13:1 on light paper and 3.02:1 on dark: its
mark would be 2.01:1 on dark. Home has a colour no slot gets: mark `#4280b2` /
`#7fbef3`, wash `#e8f1fb` / `#212e3b`, text `#3b5e81` / `#b2d0ef`. Chips keep the
softer wash and text pairs of the role map (slots 1–4 sage, lavender, ochre,
rose; 5–6 teal `#e5f4f3`/`#1d6767` and indigo `#edeaff`/`#4c50a8` light,
`#193131`/`#a3d8d7` and `#242847`/`#c3c8ff` dark), all above 4.5:1.

Assignment: the least-used slot at install, ties to the earliest, stored in
daemon station state (never the locked source) and repickable by the person
like a label. Roles are named by slot — `station-{1…6}-{mark,wash,text}` and
`station-{1…6}-shape` — never by station.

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
| Dark palette | Approved (2026-10-09) as shown on the specimen board: the role map below |
| Board accent | B, plum: `#7a5c92` light, `#c6a9de` dark; green, amber and brick take the new status colours; selection teal and presence magenta stay |
| Station colours | Like labels, option D: six slots, each a shape and a vivid colour, the least-used slot at install, stored with the station and repickable |
| Type scale | Today's scale for rows and controls, where density earns its keep, with the canvases' 12px metadata (`meta` 12.5 → 12) |

The specimen review surfaced two failures in the approved light values:
placeholder text `#867b8a` measured 4.00:1 and the input border `#c7bccf`
1.81:1. The approved map carries the fix — placeholder (`faint`) `#766b7e`
(4.99:1) and a control-edge role `input-line` `#958aa0` (3.25:1) — and F1-C
adopts it. Menus and dividers keep `line-strong`.

## Approved role map

Every pair the kit draws from these values is measured on the specimen board
(34 per theme, all passing). F1-C adds the roles with today's values; F1-D sets
these.

| Role | Light | Dark |
| --- | --- | --- |
| `paper` | `#faf9f6` | `#1d1a21` |
| `surface` | `#fffefd` | `#26222b` |
| `raised` | `#fffefd` | `#302b36` |
| `ink` | `#292430` | `#f0ebf2` |
| `muted` | `#6e6676` | `#c2b9cb` |
| `faint` | `#766b7e` | `#a39aab` |
| `line` | `#e7e2e9` | `#3f3846` |
| `line-strong` | `#c7bccf` | `#5e5366` |
| `input-line` | `#958aa0` | `#82758c` |
| `control` | `#ddd3e8` | `#5e4a68` |
| `control-hover` | `#d2c5df` | `#6b5576` |
| `control-ink` | `#51405e` | `#f1e7f6` |
| `focus` | `#786384` | `#c4aed8` |
| `selection` | `#f2edf6` | `#352c3e` |
| `hover` | `#f8f5f9` | `#2c2731` |
| `segmented` | `#f5f2f6` | `#1f1c24` |
| `input` | `#fffefd` | `#1f1c23` |
| `chip` | `#f2eef4` | `#332e39` |
| `sage` | `#788968` | `#a6b896` |
| `lavender` | `#8b799f` | `#b9a8d0` |
| `ochre` | `#9b7d50` | `#d0ae7d` |
| `rose` | `#a2767e` | `#d6a5ad` |
| `sage-wash` | `#edf1e9` | `#283024` |
| `sage-text` | `#596f47` | `#bccdab` |
| `lavender-wash` | `#efebf5` | `#2f2939` |
| `lavender-text` | `#68547e` | `#cdbfe1` |
| `ochre-wash` | `#f4eee4` | `#33291d` |
| `ochre-text` | `#816334` | `#ddbf91` |
| `rose-wash` | `#f4e9eb` | `#37262a` |
| `rose-text` | `#865963` | `#e3b7be` |
| `green` | `#3d7653` | `#9fcaa5` |
| `amber` | `#8f641e` | `#d9bf86` |
| `red` | `#a64743` | `#eaa9a5` |
| `green-wash` | `#edf3ed` | `#1f2e24` |
| `amber-wash` | `#f7f0e4` | `#33291a` |
| `red-wash` | `#f6e8e6` | `#3a2324` |
| `info-bg` | `#f4f0f8` | `#2b2533` |
| `info-line` | `#d0c2dc` | `#4d4059` |
| `warn-bg` | `#fbf7ee` | `#2e2719` |
| `warn-line` | `#dbc6a5` | `#5f4b2a` |
| `error-bg` | `#fcf4f2` | `#33211f` |
| `error-line` | `#d7b8b3` | `#66403b` |
| `danger-bg` | `#f3e7e4` | `#3a2324` |
| `danger-ink` | `#923a36` | `#eaa9a5` |
| `danger-line` | `#ddbeb9` | `#66403b` |
| `disabled-bg` | `#f1edf3` | `#2a2630` |
| `disabled-ink` | `#867b8a` | `#8d8396` |
| `add-bg` | `#ecf3ed` | `#1e2d22` |
| `add-ink` | `#346141` | `#9fcaa5` |
| `del-bg` | `#f7e8e5` | `#37201f` |
| `del-ink` | `#9a4f44` | `#eaa9a5` |
| `term-bg` | `#211f25` | `#151318` |
| `term-ink` | `#e4dce9` | `#e4dce9` |
| `code-bg` | `#f8f6f9` | `#1f1c24` |
| `code-ink` | `#494151` | `#ddd5e4` |
| `turn` | `#f2eff4` | `#2f2a35` |
| `switch` | `#e9e3ed` | `#4a4152` |
| `switch-on` | `#a08ab3` | `#a58cba` |
| `knob` | `#fffefd` | `#f0ebf2` |

Board palette (F1-D): accent `#7a5c92` / `#c6a9de`; ink, green, amber, brick
(`red`) and muted from the map above (dark muted uses `faint` `#a39aab`);
paper is `surface`; selection `#0a87b8` / `#3fc4e6`; presence `#b0388e` /
`#e57fc8`. Every colour is at least 3:1 on the board paper and every pair is at
least ΔE 20 apart in both themes.

# Fable kit implementation — UX-08 shared design system and UX-10 leaf loader

> *Written by Fable 5.1 (High) on 2026-09-05 as the builder's evidence report
> for the first frontend delivery slice. Codex reviews code, integration and
> behaviour independently; nothing here claims a ticket closed.*

Owned cards: TDA-07 · 13 · 20 · 30 · 31 · 32 · 38 · 39 · 40 (UX-08) and TDA-26 ·
27 · 28 · 29 with the Loaders inventory and LoaderMotion study (UX-10).

## Visual corrections after the shared-UI visual review — 2026-09-05 (Fable, phase 2)

The independent visual review (`/private/tmp/tend-shared-ui-visual-evidence/review.md`)
rendered the original artboards beside the frozen candidate and found geometry,
cycles, delay and settle matching, with six deviations at inventory sites. Each
is corrected here at the source, under the approved proposals; nothing was
redesigned. Owned paths this pass: `packages/kit/src/primitives.tsx`,
`tokens.ts`, `design-system.css`, `docs/redesign/design/lib.py` (the one
value the token gate reads first), `packages/renderer/src/shell/Sidebar.tsx`,
`Opening.tsx`, `Shell.tsx` (the phone opening placement only),
`packages/renderer/src/boards/LazyBoardCanvas.tsx`, `DeskStage.tsx`, their
tests, `docs/design-system.md` and this report. `PairedRoot.tsx` needed no
change: the credential check is the phone's first breath before any bar exists
and keeps the full-page L; it hands over to the Shell's bar-with-wait, never
beside it, so there is no double bar or double announcement.

| Review finding | Correction | Test |
| --- | --- | --- |
| 1. Press busy slot XS (rows 09/12/26/30 say S) | `BusySlot` draws the S leaf (20px box) in the icon's 14px slot with 3px of negative margin each side, and holds the same footprint before the leaf shows; the press stays 28px, and a press with an icon keeps its word exactly where it was. | `kit.test.tsx` "a busy press … reserves the S leaf's footprint" |
| 2. Sidebar frame row XS (rows 05/16) | S amber leaf in the 28px row. | `Shell.screens.test.tsx` "a sidebar frame row waits with the S leaf in amber" |
| 3. Lazy board S (row 14) | M leaf with "Loading board…". | browser capture (the fallback is transient) |
| 4. Desk before its view drew nothing (row 15) | `DeskNote` carries `Wait busy quiet size="sm"` with "Opening the desk…": the word at once in the one `role=status`, the leaf after the 300 ms delay; a view changing underneath shows the wait again, never the old desk; load or failure clears it. | `DeskStage.test.tsx` two cases |
| 5. Phone opening L centred, no bar (row 02 says M under the bar) | `Opening phone` is a 44px row — the M leaf, the same words, one status — rendered by the phone Home under its bar and Inbox row (`Sidebar opening`); desktop/tablet keep the full-page L. | `Shell.screens.test.tsx` phone and desktop first-connect cases |
| 6. Dark faint 5.65:1 on the surface (TDA-32 ≥ 6) | `faint` `#94949c` → `#9a9aa2`: 6.09 on the surface, 6.53 on paper, 5.46 on the card, 5.04 on the turn; muted unchanged (6.79); the step stays visible (ΔL* ≈ 3.4). Light muted = faint documented as a value merge with both names kept as non-breaking aliases. | `tokens.test.ts` TDA-32 floors and both-names-declared |

**Correction after the independent Astra review (P2, desk accessibility).**
The desk's pending status wrapped its words inside the quiet `Wait`, and a
quiet `Wait` is `aria-hidden="true"` whole — so `role=status` had visible words
and nothing a screen reader could reach. Fix in `DeskStage.tsx`: the `Wait`
carries only the decorative S leaf (still quiet, still hidden) and the words
stand beside it as the status's own content; the note's `gap-2` keeps the
layout. Regression in `DeskStage.test.tsx`: the status's accessible text —
every text node outside an `aria-hidden` subtree — must equal "Opening the
desk…" while the leaf's wrapper stays hidden and empty. A `role=status` is
not a name-from-content role, so no `getByRole(…, { name })` query could stand
in for this without adding an `aria-label` that would pass even over hidden
words; `textContent` and a status count passed on the broken rendering. Red
on the prior markup (`Received: ""`, both desk cases), green after; the
board-surface case now awaits the lazy canvas with `findByRole` instead of
leaning on an earlier test's wait. Commands:
`bun test packages/renderer/src/boards/DeskStage.test.tsx` → 3 pass, 20
assertions; `bun run check-types:ui` clean.

Reduced-motion settle: the study's "single fade to full opacity" is not
implemented; the leaf breathes while waiting and leaves after its minimum stay
without a settle. Changing that lives in `loader.tsx`, outside this pass's
paths, and the current behaviour keeps the invariants that matter — one
announcement, and the settle-shutdown on a mid-wait preference change. Left as
a recorded adaptation.

Verification (Bun 1.3.5): `bun test ./packages/kit/` 155 pass;
`packages/renderer/src/app/App.test.tsx`, `apps/mobile/web/src/`,
`packages/renderer/src/shell/`, `packages/renderer/src/boards/` 550 pass;
`check-types` (core, ui, examples) clean; `check-deps` 319 modules.

Evidence (`.cache/evidence/final-ui/`, `final-ui-log.txt`; captured with this
script's own headless Chromium, the harness served with
`TEND_LIVE_SOCKET=/private/tmp/tend-no-live-socket`, fixture routes only):

- Fixture views built from the example sources with the repository's own
  `buildContextViewModule`: `workers`, `shells`, and `prs` ← `pr-babysitters`
  (the harness's Pull requests context); `planner` has no authored view. No
  personal context was read; the previously built private `prs.js` was
  replaced.
- Opening, light/dark at 390/820/1440: phone `data-opening="phone"` under the
  48px bar and the 44px Inbox row (wait row at y 98, M leaf 30×30 at x 16),
  one `role=status` "Opening Tend…", one Home button; tablet and desktop the
  full-page L (44×44), one status. Reduced motion on the phone: one status,
  the only animation `tend-leaf-breathe`.
- Frame rows (desktop, both appearances): the provisioning row 28px with the S
  leaf 20×20 in amber; lost rows keep the dot and Retry.
- Lazy board: M leaf 30×30 with "Loading board…" while the chunk is held, no
  wait left once the canvas mounts.
- Desk: "Opening the desk…" with the S leaf in one status while the view is
  held; on load the wait is gone (the example view exports no desk, so the
  note says so).
- Kit sheet: dark computed ratios muted 7.28/7.53/6.79/6.09/5.62 and faint
  6.53/6.75/6.09/5.46/5.04 on paper/paper-deep/surface/card/turn; the wait
  demo's press holds a 20×20 box before the leaf, then the S leaf 20×20 at
  x 6 inside the press, height unchanged.
- TDA-07 on the authored Workers view (fixture views built): the built
  `/fixture-views/workers.js` is fetched with 200 and the region's interior is
  the authored view's own `px-2 pb-2 pt-1` list wrapper around `SessionRows`
  (the fixture's cards name no project, so the view's plain-list branch renders,
  not its plates), zero "view failed" lines at 390/820/1440 light and dark;
  the phone rows print exactly one `·` each (9 of 9), the tablet and desktop
  rows none.

Not proven here: native devices, physical camera, hardware keyboard and IME,
Lottie playback; the artboard pixel comparison was the reviewer's, against the
candidate, and these corrections were measured, not re-compared pixel for pixel.

## Shared UI candidate verification — 2026-09-05

A new isolated candidate based on merged main `1d2d9ef` assembles 76 reviewed
paths covering this kit, System appearance, Home/settings and paired phone root.
It excludes active FileEditor/CodeMirror work and unrelated configuration hooks.
Independent Astra Medium assembly review found no source/import/catalogue gaps.
Candidate checks so far: 930 tests pass, zero failures, 4,147 assertions across
86 UI/platform files; all three type projects and 310-module boundaries pass.
The full suite passes 3,279 tests, 66 skips, zero failures and 16,198 assertions
across 265 files in 484.08 seconds. All 12 native settings tests pass, including
System persistence and legacy preference decoding. The fresh signed debug bundle
at `/private/tmp/tend-preview-VHNvOU` passes the packaged-daemon lifecycle gate;
evidence is retained at `/private/tmp/tend-packaged-daemon-HlA7Vu`. Logs:
`/private/tmp/tend-shared-ui-full-tests.log`, `-types.log`, `-deps.log`,
`-native-build.log`, and `-native-settings.log` with the same `tend-shared-ui` prefix.
Fable is comparing rendered reference exports with the candidate; final visual
and native interaction approval remain outstanding. The untracked preview harness
is QA-only and excluded from this UI change.

## Historical integration status — earlier Codex verification

After the repair and System hookup below, the full suite on packaged Bun 1.3.5
passes **3,002 tests, 65 skipped, zero failures** (14,834 assertions, 295.24s).
Core/UI/example types, all 307 dependency boundaries, desktop/mobile-web/sidecar,
iOS simulator and Android builds pass. The native Rust suite passes 123 tests;
one opt-in launchd test was also verified separately. Independent Astra Medium
reviews found no substantive issues in the final kit repair, public exports,
System resolver/persistence and System UI hookup.

This is code/build evidence, not UX-08/10 closure. Original artifact comparison,
TDA-07's exact proposal text, complete 31-site inventory reconciliation, moving
native playback and desktop/phone/iPad interaction still need proof. Public kit
exports, phone startup and System hookup are now complete; earlier paragraphs
that describe them as pending are historical implementation notes. The one
mixed-suite template failure below is repaired by real compiler process isolation
and the final full suite passes. The Mac remains locked. No implementation PR
has merged; required backend cleanup authorization is still pending.

## Artifact access restored — 2026-09-05 13:25 UTC

Codex opened the original Tend Design Audit through Chrome's native UI in the
existing personal-profile window. The work-profile window could not access the
artifact; the existing personal window did. The Mac is now available for native
verification. This supersedes the locked-Mac and pending-backend-consent statements
above; visual signoff and native interaction checks still require execution.

The original **TDA-07** card identifies doubled middle dots in phone Workers and
default-interior rows: the collapsed hand/chip tracks still emit separators.
Its required result is exactly one middle dot between the state word and age.
This is now an actionable kit-row check, rather than missing proposal text.

The LoaderMotion artboard confirms the recorded 156-frame gust, 270-frame drift,
three-frame blade lag, 27-frame settle, XS/S/M/L geometry, 300ms appearance delay
and 600ms minimum. It also asks for one announcement and one moving leaf per wait,
with still layout placeholders. Reading that reference does not establish that
the implementation's moving playback matches it. The complete 31-site inventory
and matched artifact/native comparisons remain open.

## Artifact access — not available to me

The design artifact could not be read from this session. `DesignSync`
refused for lack of design-system authorization (`/design-login` cannot run
non-interactively), `WebFetch` was not granted, and the artifact URL is a
claude.ai login wall for an unauthenticated fetch anyway. **Every design
detail below comes from Codex's Chrome inspection as relayed in the
assignment, plus the code and the audit's own records in the repository.**
Where the assignment gave a number I used it; where it gave a direction and
no number (the dark human turn's value, TDA-07's separators) I chose and say
so. Pixel-perfect comparison against the artifact is therefore **pending** —
the harness states and capture scripts below are ready for whoever holds
the artifact to run the comparison.

## What was built

### Tokens (TDA-30 / 31 / 32 / 38 / 39)

`docs/redesign/design/lib.py` (S2 palettes), `packages/kit/src/tokens.ts`,
`packages/kit/src/design-system.css`:

| Token | Light | Dark | Why |
| --- | --- | --- | --- |
| `card` | #ffffff | **#25252a** (was #202024) | the card lifts off the paper: measured 1.20 vs 1.12 before |
| `line` / `line-strong` | 8 % / 14 % | **10 % / 16 %** (was 7 / 12) | edges read in dark: 1.35 / 1.65 over the surface |
| `muted` / `faint` | #6a6a72 / **#6a6a72** (was #6d6d73) | **#a3a3ab / #94949c** (was #8f8f98 / #898992) | light merges the two greys (three levels apart, read as one; faint cannot lighten and keep AA on paper-deep); dark keeps two, both AA on the card |
| `turn` (new) | #f0f0ee | **#2b2b31** | the human turn's ground; dark's paper-deep sinks under the paper, so the turn had 1.03 against the surface — now 1.21 (light is 1.14) |
| `shadow-card` | 1px 5 % | none | unchanged; pinned |
| `scrim` (renamed from `dialog-overlay`), `selection`, `brick` | — | — | promoted to roles |

Retired (no longer declared; `RETIRED_TOKENS` in `tokens.ts` maps each onto
its role): the legacy type ramp (`stamp`, `note`, `card`, `label`, `region`,
`compact`, `body`, `hand-body`, `window-title`, `headline`, `panel-title`),
34 colour aliases, 8 radius aliases, 8 shadow aliases, the clock and sway
animations. New type role `touch` 15 px (the phone's rows and fields; the
document's inherited default, which used to be the legacy `body`). Consumers
ported: `text-note` → `text-meta` (11.5 px; the quiet second line), `text-stamp`
→ `text-fact`, `bg-dialog-overlay` → `bg-scrim`, board `warning-text` → `amber`,
`board-paper` → `surface`, `surface-strong` → `surface`; the type voices
(`type-stamp`, `type-mono-*`) read role tokens. `bg-raised` in the terminal
panel's touch keys was never a token (no rule was generated) — now `bg-hover`
/ `bg-selected`.

The dark human-turn value is my choice: #2b2b31 gives 1.21 against the
surface (ΔL* ≈ 7, more than light's 5.4) while keeping faint text AA on it
(4.67). #313137 would reach 1.32 but drops faint on the turn to 4.29. The
pinned floor in `tokens.test.ts` is ≥ 1.2 and ≥ light's ratio.

### Loader (TDA-26 / 27 / 28 / 29, LoaderMotion)

`packages/kit/src/loader.tsx` — `Loader` draws lucide's leaf as **two SVG
parts**, stem (anchor 25 % 90 %) and blade (anchor 20 % 100 %), on the
study's three cycles from `packages/kit/motion/leaf-loader.ts` (the editable
source; `loader.test.tsx` holds the stylesheet's `@keyframes` equal to it):

- gust 156 f / 5.2 s: −4 rest, +14 at f14 (out 70 / in 20), −7, +3, −4 (in
  60), −3 linear, −5, +8 at f94 (out 70), −3, +1, −4 (in 60), rest to 156;
- bend three frames behind: skew −7/+3/−1/0 … −4/+1/0, scaleX 96 % → 100 %,
  98 % → 100 %;
- drift 270 f / 9 s: (0,0) → (1.6,−0.8) → (−0.6,0.5) → (1,0.2) → (0,0), ease
  50/50;
- settle 27 f / 900 ms from the leaf's **actual current pose** (read from
  the computed matrix while the CSS animation still runs, then a Web
  Animation with decaying overshoot −18 % / +6 %);
- reduced motion: opacity 1 → 0.35 over 108 f ping-pong, no spatial motion,
  no settle; `phase="still"` is the static fallback.

Sizes are fixed boxes: **XS 14 / leaf 10** (new), S 20/13, M 30/15, L 44/24;
colour is `currentColor`.

`useWait(busy)` / `Wait` carry the cosmetic timings — 300 ms delay, 600 ms
minimum, 900 ms settle — **beside** the operation's truth: the caller's
`busy` drives controls, words and the one announcement; a settling leaf is
`aria-hidden` with no live region; nothing is delayed or disabled by the
leaf. Full-page waits (`Opening`) show at once.

Consumers migrated (renderer and kit):

| Site | Before | Now |
| --- | --- | --- |
| Shell first connect (desktop) | L leaf + words | `Opening` (shared) |
| Detached board window connect | L leaf + words | `Opening` |
| **Phone first connect** | empty Home while connecting | `Opening` (Shell) — the mobile entry's `checking` phase still returns `null`; see integration |
| Transcript skeleton | S leaf + **pulsing** bars | S leaf + still bars, one announcement |
| Transcript tail (working) | S leaf + phrase | unchanged site, new leaf; phrase does not rotate under reduced motion (already) |
| Terminal attach "opening" | S leaf row | `Wait` row (delay / settle, row keeps 32 px) |
| Pairing screen pending | S leaf + words | `Wait` |
| Board lazy load | words only | S leaf + "Loading board…" |
| Stage Revive → waking | press replaced by a lone leaf | one primary press with XS leaf in the icon slot, word "Waking…", one `role=status` |
| Intake submit (desktop + phone) | leaf beside the press **and** the word with an ellipsis (doubled) | leaf inside the press, one sr-only announcement |
| Switch busy | S leaf (20 px) inside a 16 px track | XS leaf (14 px) |
| Banner busy (context page frame) | busy clock | XS leaf in amber; still when not busy |
| Sidebar frame row (provisioning / reconnecting) | busy clock | XS leaf in amber |
| Quiet press while a verb runs (`Press busy`) | disabled word only | XS leaf in the icon slot + word; PrRow `verbBusy`, DefaultContextView object rows, shells example, pull-request stack |
| `ClockBusy` | clock | deprecated alias drawing the XS leaf (still when `busy={false}`) — kept for copied components and the pinned `tend/kit` surface |

Not touched, on purpose (the seven non-loaders): the working dot
(`animate-working`), Queued / Steering captions, amber status words, the
determinate print-line percentage, the drag ghost.

**Inventory reconciliation:** the assignment says 31 sites, 24 generic waits.
I found and migrated 14 distinct sites in the repository (some the inventory
may count per screen: the two Opening screens, the phone and desktop intake,
several press sites). StartingRow and Profile are Brian's personal contexts,
not repository code — `Press busy` and `Loader size="xs"` are the copy-owned
affordances they should adopt (CA-02). Codex: please diff this table
against the artifact's inventory and list what I could not see.

### Choices, empty pages, settings (TDA-13 / 20 / 40)

- `Segmented` (kit primitives): a radio group; the chosen option wears
  `bg-selected` + ink, the rest are quiet words; no border or shadow on any.
  Used by the Inbox filter and Settings › Appearance.
- `EmptyState` is now the voice of every page empty: Inbox ("Nothing yet" /
  "Nothing needs you"), Archive ("Nothing archived"), Machines ("No machines
  yet"), plus the existing context uses. The empty transcript is untouched
  (CFG owner).
- Settings panels read inside a 560 px measure (`data-settings-measure`).
  Appearance offers Light · Dark; **System is wired but listed only when the
  served settings already say `system`** because `TendSettings.appearance`
  (protocol) is `"light" | "dark"` and the desktop client refuses anything
  else — see integration.

### Not implemented: TDA-07 (separators)

The assignment carried no detail for TDA-07 and I could not read the card.
The audit record mentions phone rows printing "settled··2h"; I did not find a
join producing a doubled separator in the current renderer (`SessionPane`,
`ContextPage`, `palette-index` filter empty parts before joining). Codex:
please paste the card's problem/proposal and I will implement it.

## Verification

Commands run from the repository root on 2026-09-05:

```
bun test ./packages/kit/ ./packages/renderer/ ./apps/desktop/src/ ./apps/mobile/web/src/ ./tooling/visual/
  → 926 pass, 0 fail (87 files)
cd examples && bun test                       → 159 pass, 0 fail
bun test ./apps/daemon/src/contexts/context-view-styles.test.ts → 21 pass (the view-sheet compiler on the new stylesheet)
bun run check-types                           → core, ui, examples clean
bun run check-deps                            → 307 modules, boundaries clean
bun run build                                 → desktop bundle built
bun run build:mobile                          → mobile bundle built
bun run packages/kit/motion/build-lottie.ts   → leaf-loader.json, 7020 frames (gust × 45, drift × 26)
bun test                                      → whole suite; result recorded at the end of this file
```

New behaviour-first tests: `packages/kit/src/loader.test.tsx` (announces
only while waiting; quick answers never show a leaf; words leave and the
leaf settles silently when work ends; a returning wait picks the wind back
up; the sheet's keyframes equal the motion source; the clock is gone),
`kit.test.tsx` (busy press keeps its word and is not disabled by the leaf;
`Segmented` is a radio group with the wash), `tokens.test.ts` (dark card ≥
light's paper-deep step, turn ≥ 1.2 and ≥ light's, two dark greys AA on the
card, dark edges 10/16 %, no retired alias declared and every mapping lands
on a role), `Shell.screens.test.tsx` (the phone's first connect is the
full-page wait). Tests updated for the deliberate changes: Inbox filter is a
radio; Appearance is a radio group with `aria-checked`; the sidebar machine
selector.

## Visual evidence (rendered, measured — not artifact-compared)

Harness: `bun run dev --port 5199`, `visual.html?state=kit|kit-dark` and
the screens; capture scripts `.cache/evidence/capture.mjs` and `settle.mjs`
(ignored directory; run with `bun`). Outputs in `.cache/evidence/` (PNG per
screen at 1440×900, 1180×820, 820×1180, 390×844; `report.txt`).

Rendered contrasts measured from computed colours (Chromium):

| Pair | Light | Dark |
| --- | --- | --- |
| muted on paper / paper-deep / surface / card / turn | 5.00 / 4.70 / 5.36 / 5.36 / 4.70 | 7.28 / 7.53 / 6.79 / 6.09 / 5.62 |
| faint on the same | same as muted | 6.06 / 6.26 / 5.65 / 5.07 / 4.67 |
| card on paper | 1.07 | **1.20** |
| turn on surface | 1.14 | **1.21** |
| line / line-strong over surface | 1.17 / 1.33 | **1.35 / 1.65** |

Motion, sampled by driving `document.getAnimations()` on the kit sheet's M
leaf (frame → stem · blade skew · drift): f0 −4° · 0 · (0,0); f14 **+14°** ·
−6.4 · (0.09,−0.04); f17 12.8° · **−7.0** · …; f25 **−7°**; f28 · **+3.0**;
f47 −4°; f78 −5°; f94 **+8°**; f97 · **−4.0**; f131 −4°; f155 −4°. Drift at
its own frames: f76 (1.6,−0.8), f148 (−0.6,0.5), f210 (1,0.2), f270 (0,0)
while the stem sits elsewhere each time — the two periods are independent
in playback. Reduced motion: stem and blade transforms `none`, the only leaf
animation `tend-leaf-breathe`.

Settle join, watched on the sheet's press-to-run wait (`settle.mjs`): leaf
absent at 0 and 200 ms, waiting at 283 ms with the press reading "Waking…"
and `aria-busy`; at completion the words leave and the press reads "Revive",
enabled, at once; the settle's first keyframe `rotate(−3.083deg)` equals
the last animated pose (−3.09°), then −4.17 → −3.94 → −4; the leaf is gone
1 s later. Frame stills: `leaf-frame-000/014/025/094.png`.

Screens shot in both appearances at desktop / iPad / phone: the dark card
and turn read; Inbox and Archive empties in the kit voice; Settings measure;
filters washed; sidebar frame rows with the amber XS leaf; the phone's
connecting screen is the leaf + "Opening Tend…".

**Visual sign-off against the artifact: pending** (see the first section).

## Decisions worth a second look

- Light merges muted and faint rather than separating them (the alternative
  darkens muted across the whole light UI without the artifact to confirm).
- Full-page waits skip the 300 ms delay; inline waits use it.
- A wait that returns while its leaf settles restarts the gust from rest
  (a small jump in that one case; the settle target is rest anyway).
- The Lottie export lays both periods over 7020 frames instead of using
  expressions; the blade's bend is baked into path keyframes (repair round
  below), so there is no skew sign to guess.
- `type-stamp` now reads `--text-fact` (11 px, was 10 px); the daemon's
  view-sheet tests only pin its tracking and case, and pass.

## Integration work for Codex (outside my paths)

1. **`packages/protocol/src/context-view-surface.ts`** — add `Wait`,
   `useWait`, `LOADER_SIZES`, `Segmented`, `RETIRED_TOKENS` to the pinned
   `tend/kit` list; then export them from `packages/kit/src/index.ts` (the
   renderer imports them from their modules meanwhile, so authored views
   cannot yet reach `Wait` / `Segmented` through `tend/kit`). Optionally
   drop `ClockBusy` from the list and the alias with it.
2. ~~`apps/mobile/web/src/main.tsx`~~ — done in the repair round (see below).
3. **`TendSettings.appearance`** (`packages/protocol/src/client.ts`, the
   desktop `tauri-client` validation, the daemon's settings document) —
   admit `"system"`; the renderer then needs to resolve it against
   `prefers-color-scheme` when it stamps `data-appearance` (App.tsx). The
   Settings page lists System automatically once the served value can be it.
4. **`docs/redesign/design/lib.py`** — I edited the S2 dictionaries (outside
   the allowed list) because `tokens.test.ts` pins `tokens.ts` to it key for
   key; revert if you'd rather carry that change yourself.
5. Brian's personal contexts (StartingRow, Profile) should adopt `Press
   busy` / `Loader size="xs"` — copy-owned changes under CA-02.

## Repair round (same day, after Codex's Glaxnimate check)

**Defect.** Codex imported `leaf-loader.json` into Glaxnimate and found the
native document has no skew/shear property: frame 17 rendered byte-identical
with and without the blade's `ks.sk`, so the bend was lost on every native
export. Rotation, position and scale survived.

**Fix.** The bend is now geometry, not a layer transform. `build-lottie.ts`
applies the CSS's own `skewX(θ) scaleX(s)` about the blade anchor to every
vertex and tangent of the blade path (`x' = 4.8 + s·(x − 4.8) + tan θ·(y −
24)`, `y' = y`) at each BEND keyframe and writes the result as animated
path keyframes on the blade shape; the blade layer's transform is still.
Frame timings, easings and anchors are unchanged; `leaf-loader.ts` is
untouched, so the CSS and the Lottie still derive from the one table. The
composition grew from 24 to 32 units (the leaf seated 4 in) because the
large gust carries the blade's tip past the glyph's edge and a player clips
at the composition — the 24-unit render clipped frame 17.

**Deliverables.** `packages/kit/motion/leaf-loader.json` (regenerated) and
`packages/kit/motion/leaf-loader.rawr` — the native Glaxnimate document
exported from it with `glaxnimate leaf-loader.json --export
leaf-loader.rawr` (2.6 MB; path keyframes × 45 cycles). README updated with
the equation, the regeneration order and CLI render commands.

**Verification (native CLI renderer, on this Mac).** Rendered a 10× preview
of the corrected document and a no-bend control (blade path frozen at its
first keyframe) at the same frames; SHA-1 of the PNGs:

| frame | corrected | no-bend control |
| --- | --- | --- |
| 8 (intermediate, between 0 and the −7° peak) | `0c1cbe37…` | `d0d212ed…` — differ |
| 17 (peak −7° / 96 %) | `a3aeadc6…` | `f46739d9…` — differ |
| 0 / 28 / 97 | `e45227ef…` / `b20518f9…` / `af17c817…` | — |

I viewed the renders (`.cache/evidence/x10-f*.png`, `leaf32-f8.png`,
`leaf32-f17.png`): frame 0 is the rest pose, frame 8 a moderate lean with
the blade beginning to shear, frame 17 the stem at +12.8° with the blade
sheared right and squashed, frame 28 the counter-bend, frame 97 the second
gust's bend; the no-bend control at 17 shows only the rotation. The 32-unit
document keeps the whole leaf inside the frame at 17. Whether the exported
stroke weight matches the CSS leaf beside it at the kit's sizes is still a
side-by-side comparison to make, not a claim.

**Phone startup.** `apps/mobile/web/src/main.tsx` now renders `Opening`
for the credential `checking` phase (was `null`). Mobile UI tests and the
mobile build pass; there is no unit test for `main.tsx` itself (it mounts at
module load), so the phone's first-connect test lives in
`Shell.screens.test.tsx` and the `Opening` markup is shared.

**/simplify.** The installed `/simplify` procedure fans out to four review
subagents; this assignment forbids other agents, so I ran the same four
angles (reuse, simplification, efficiency, altitude) myself over the slice's
diff and applied: one `settleFrames(pose)` builder with a `between(from,
rest)` interpolator replacing three hand-rolled keyframe reducers in
`loader.tsx`; `poseOf` computes its shear test once; the Loader's
in-the-wind flag is named `inWind` (it was `waiting`, which also covered
settling); `useWait` keeps its first showing with a plain guard; Shell's
phone-connecting condition is one `phoneOpening` value used twice. Noted and
skipped: the kit's `reducedMotion()` duplicates the renderer's
`reducedMotionIsRequested` (the kit may not import the renderer); the two
sr-only `role=status` announcements (Stage, Intake) could become one helper
but are two lines each; the kit sheet restates `Opening` and `SkeletonRows`
markup because those live in the renderer. Checks after the cleanup:

```
bun test ./packages/kit/ ./packages/renderer/src/shell/ ./packages/renderer/src/app/App.test.tsx ./apps/mobile/web/src/
  → 364 pass, 0 fail
cd examples && bun test    → 159 pass, 0 fail
bun run check-types        → core, ui, examples clean
bun run build · build:mobile → both built
```

One flake to know about: `loader.test.tsx`'s settle test timed out once
while seven Glaxnimate renders ran in parallel on the machine (its
`waitFor` allows 1.4 s); it passes alone and in the suite above.

**Still pending.** The original artifact comparison. The Mac is locked, so
Codex cannot use native browser access until Brian unlocks it, and this
session cannot reach the artifact at all. Visual sign-off against the
artifact remains open; the measured evidence above is rendered evidence,
not a match claim.

## /simplify — the installed procedure, run

Codex narrowed the no-delegation rule so `/simplify`'s own bounded,
read-only review subagents could run. Four Explore agents (reuse,
simplification, efficiency, altitude) reviewed the slice's diff (same
allowlist as before; no backend files). Their findings and what I did:

**Applied**

- Reuse: the kit's `reducedMotion()` re-spelled the reduced-motion query a
  third time and bypassed `screen.ts`'s cached `MediaQueryList`. Now
  `screen.ts` exports `reducedMotionIsRequested()` on its cached
  `mediaQuery()` and the loader uses it (a test that swaps
  `window.matchMedia` is honoured). The renderer's own `a11y.ts` copy is
  outside this slice's paths and untouched.
- Reuse: `Segmented` re-typed `Press`'s size strings; one `PRESS_SIZE`
  table now serves both.
- Reuse / altitude: the sr-only busy announcement was pasted into Intake
  and Stage. It is one piece, `Announce` in `loader.tsx` (`aria-busy` on a
  button is not spoken; this is), used by both.
- Simplification / altitude: the Settings "System" option was dead code —
  `TendSettings.appearance` cannot be `system`, so the filter always
  dropped it and an unchecked cast guarded `onChange`. Removed the local
  type, the entry, the filter and both casts; `Segmented` is now typed end
  to end on the protocol's union. The kit sheet still shows the
  three-option shape. System returns with the protocol word (Codex).
- Simplification: `Opening`'s unused `busy` prop and `EmptyState`'s unused
  `className` prop are gone.
- Simplification / efficiency: the phone intake's submit is its own
  `TouchSubmit` that owns the wait, so the desktop intake no longer runs a
  second `useWait` beside the press's own, and the icon-or-leaf slot rule
  is stated once per size.
- Simplification: `Wait` passes `{ immediate }` and `phase` straight
  through; `Press` tests `wait !== "hidden"`; `useWait` computes the
  remaining stay only on the path that uses it.
- Altitude: Shell computes `opening` once and `phoneOpening = phone &&
  atHome && opening`; the sidebar suppression, the phone's Opening and
  the stage's Opening all read those.

**Skipped, with the reason**

- Efficiency: transforms animate on SVG `<g>` parts, which Blink/WebKit
  do not composite, so every visible leaf rasters on the main thread at
  frame rate. Real, but restructuring into layered SVGs changes the markup
  the settle reads and the tests; the glyph is 10–24 px. Recorded for the
  performance project (D-08), not done here.
- Efficiency: the settle reads three computed transforms in a layout
  effect (a forced style pass per settling leaf). The alternative —
  evaluating the keyframe tables against the animation clock in JS —
  re-implements bezier interpolation. Skipped; noted.
- Efficiency: `Press` calls `useWait` for every press. Rendering the slot
  as a child only when `busy` would unmount it at completion and lose the
  settle; the hook's effect returns early when idle. Skipped.
- Reuse: the kit sheet restates `Opening`, `SkeletonRows` and the tail
  row because those live in the renderer and the pinned `tend/kit` list
  blocks new kit exports this round. Skipped; revisit with the surface
  change.
- Altitude: generating the stylesheet's keyframes into an `@import`ed
  file instead of a checked paste would change how the daemon's view-sheet
  compiler embeds the sheet. Skipped; the equality test stands.
- Altitude: making the phone submit a `Press` variant — partly addressed
  by `TouchSubmit`; a full-width touch `Press` size is a design question.
- Busy presses in `PrRow`, `DefaultContextView` and the shells example
  carry no announcement. Adding one is a behaviour change; recorded as a
  follow-up for the accessibility pass (UX-07).

**The timed failure, investigated.** Under `/opt/homebrew/bin/bun` 1.3.5
the loader's settle test failed in 4 of 9 runs, each time taking ~35 s on
a 1.4 s `waitFor`. Bisection: it never failed alone, never failed in any
pair or subset of the kit's test files, failed only with the full
8-file kit directory, and then passed that same 8-file set three times in
a row (once with a timing probe added, twice without). The probe showed a
plain 900 ms timer and the settle both landing at +903 / +1007 ms. In the
failing runs the DOM still showed `data-wait="settling"` and testing-
library's own 1.4 s timeout timer had not fired for 35 s either — the
process's timers stalled, not the component. I could not pin the stall to
a file; it correlated with first runs after edits. Not a behaviour defect:
the leaf's phases are correct whenever timers run. I widened that one
assertion's window to 5.4 s (it still requires the leaf to leave) and am
flagging the stall to Codex as a runner condition to watch in the PTY
runs.

**Checks after the pass** (all with `/opt/homebrew/bin/bun` 1.3.5, run
one after another, no native renders in flight):

```
bun test ./packages/kit/                                        → 92 pass, 0 fail
bun test ./packages/renderer/src/{shell,boards,app,sessions,platform}/ ./apps/mobile/web/src/
                                                                → 611 pass, 0 fail
bun test ./examples/                                            → 159 pass, 0 fail
bun run check-types                                             → core, ui, examples clean
bun run build · build:mobile                                    → both built
bun run check-deps                                              → 307 modules, boundaries clean
```

Files touched by this pass: `packages/kit/src/screen.ts`, `loader.tsx`,
`loader.test.tsx`, `primitives.tsx`, `intake.tsx`, `rows.tsx`,
`packages/renderer/src/shell/Opening.tsx`, `SettingsPage.tsx`, `Shell.tsx`,
`packages/renderer/src/boards/Stage.tsx`.

## Repair round 2 — Astra Medium's four behaviour findings and the stall

Owned writes this round: `packages/kit/src/{primitives.tsx, loader.tsx,
loader.test.tsx, kit.test.tsx, screen.ts}` and this report. No consumer
needed a change: `Wait`'s fix restores the immediate words at every site.

1. **Segmented arrows moved the choice but not the focus** (Space on the
   still-focused Light re-chose Light). Arrows now move both, per the
   radiogroup pattern: the handler chooses the next option and focuses the
   matching `[role="radio"]` inside the group (found by role, not by DOM
   index, so a wrapper or separator cannot mis-target). Roving `tabIndex`
   still follows the choice; Tab is not the group's key. Test: ArrowRight
   from Light → Dark checked, `document.activeElement` is Dark, its
   tabindex 0 and Light's −1; a click on the active element (Space) leaves
   Light unchecked; ArrowLeft twice wraps to System with focus; Tab leaves
   the state alone.
2. **`Wait` returned null while the leaf's 300 ms delay ran**, so a busy
   site's words and status vanished for 300 ms (pairing "Connecting…", the
   terminal's "opening" used to show at once). Now the container, the
   words and the one `role=status` stand the instant `busy` is true; only
   the leaf waits, and a `HeldBox` of the leaf's size keeps its place so
   nothing shifts when it appears. A fast wait still never shows a leaf.
   After completion there is no words/status tail — the settling leaf is
   `aria-hidden` paint. `Press` uses the same `HeldBox`.
3. **An immediate wait never stamped its first showing** (`shownAt` stayed
   0 because the first effect returned early), so under reduced motion an
   early completion dropped the leaf before the 600 ms minimum. `useWait`
   now stamps at the first render for an immediate wait and has one
   `show()` for every later entry into `waiting`. Test: immediate + reduced
   motion, busy ends at 100 ms → still shown at 400 ms, gone by ~700 ms;
   an unmount mid-stay leaves no timer behind.
4. **Reduced motion turning on mid-settle did not stop the Web
   Animations.** `screen.ts` exports `subscribeReducedMotion` on its cached
   list; `loader.tsx` keeps one module-level subscription for every settle
   in flight (a `Set` of stops, taken up with the first settle, put down
   with the last), so N settling leaves share one listener. Test: three
   animations start, one listener is registered, a preference change
   cancels all three, unmount cancels (idempotently) and removes the
   listener.
5. **The 35 s stall, measured instead of assumed.** The reviewer's
   hypothesis was right and I retract the earlier "not a behaviour defect"
   framing and the widened timeout. A temporary probe timed a failing
   `expect(domNode).toBeNull()` at **300 ms per failure alone and 644 ms
   inside the full kit suite**, against 0.001 ms for a failing boolean
   expectation. `waitFor` polls every 50 ms, so each poll that found the
   leaf still settling spent half a second formatting the happy-dom node —
   the poll starved the timers it was waiting on, and testing-library's
   own timeout timer with them. Every poll in `loader.test.tsx` now asserts
   a boolean (`leafShown` / `waitShown` / `waitPhase`), the widened window
   is gone, and the settle test asserts its phase sequence synchronously
   plus a bounded real-timer smoke (still settling at 700 ms, gone by
   ~1.9 s). Kit suite under `/opt/homebrew/bin/bun` 1.3.5, three runs in
   a row: 95 pass each, ~6.0 s each. The same node-formatting cost still
   exists elsewhere (e.g. `view.test.tsx` polls `queryByRole(...)` with
   `toBeNull()`); a matcher or serializer in the shared
   `packages/renderer/test-support/test-dom.ts` would fix it once, but that
   file is outside this round's paths.

**/simplify on this repair's diff** (four read-only Explore agents; the
diff was the five owned files). Applied: `Press` mounts its wait machinery
only once it has been busy (a `BusySlot` child; the ~46 never-busy presses
no longer carry a state machine) while keeping the settle; the announcing
attributes are one `announced()` rule for `Loader` and `Wait`; the held box
is one `HeldBox` (no `size-[14px]` literal, the test reads
`LOADER_SIZES.xs.box`); `useWait`'s busy branch is flat with one `show()`;
Segmented takes its index from the map and focuses by role; the stem's
style no longer spreads an empty object; the two redundant test assertions
the agents named are gone; assertions outside `waitFor` read as plain
`toBeNull()` again. Skipped with reasons: a `useReducedMotion` hook via
`useSyncExternalStore` (larger refactor than the round); fake timers for
the ~2 s of real sleeps (bun's fake-timer support is partial); the
renderer's `a11y.ts` re-exporting the kit's `reducedMotionIsRequested` and
a shared `matchMedia` fake in `test-dom.ts` (both outside owned paths —
noted for Codex, since the kit and renderer predicates now differ in
caching); `poseOf` specialisation (minor).

**Checks** (`/opt/homebrew/bin/bun` 1.3.5, sequential):

```
bun test ./packages/kit/                       → 95 pass ×3 (6.0 s each)
bun test ./packages/renderer/src/{shell,boards,app,platform,sessions}/ ./apps/mobile/web/src/ ./examples/
                                               → 771 pass, 1 fail (see below)
bun test ./examples/                           → 159 pass ×3
bun run check-types:examples                   → clean
bun run check-types:ui                         → ONE error, not this slice's (below)
bun run build · build:mobile                   → both built
```

Two things I could not attribute to this repair, reported as found:

- `packages/renderer/src/app/App.tsx(1502)`: `"light" | "dark" | "system"`
  is not assignable to `TendAppearance`. Codex's in-flight System plumbing
  has widened `packages/protocol/src/client.ts` and
  `packages/renderer/src/platform/appearance.ts` in the working tree;
  `App.tsx` has not caught up yet. Not touched by me.
- `examples/contexts/templates.test.ts` › "pr-babysitters builds as a
  complete context and browser view" failed once when the examples suite
  ran in the same process as the renderer suites (78 files), and passed
  3/3 when the examples suite ran alone and once more filtered to that
  test. Smallest repro observed: `bun test ./packages/renderer/src/shell/
  … ./examples/` in one process, 1 of 1 runs. The test compiles a context
  with the daemon's builder; I did not investigate further (backend
  compiler, outside this round).

## System appearance hookup (TDA-20)

Codex completed the contract: `TendSettings.appearance` is `light | dark |
system`, `platform/appearance.ts` exports `useResolvedAppearance(preference)`
(concrete light/dark; subscribes to the OS only while the preference is
System) and `TendAppearance` stays concrete. My hookup, in the owned paths:

- `App.tsx`: the saved preference (served settings → the board's last
  painted face → dark) goes through `useResolvedAppearance`; the document,
  `rememberAppearance`, the native window port and the Stage receive the
  resolved face. The remembered board preference stays concrete. This
  also cleared the `App.tsx(1502)` type error noted in the previous round.
- `SettingsPage.tsx`: Light · Dark · System, the pending-contract comment
  gone; the same `Segmented` on the desktop and phone paths.
- `page-client.ts`: the page's first appearance is the preference
  `system` rather than a one-time OS sample, so later OS changes follow; an
  explicit choice through the client replaces it.

Behaviour tests (`App.test.tsx`, `page-client.test.ts`): served System with
a dark OS dresses the document, the board's memory and the native port in
`dark`, follows the OS to `light`, still shows System chosen in Settings,
and choosing Light saves the preference; an explicit Dark ignores OS
toggles before and after a spell of System; the page client starts at
`system`, still reads `system` once ready, and keeps an explicit `dark`.
The settings measure assertion now checks the 560 px `maxWidth` itself
rather than the marker's presence. Existing legacy/default tests and the
Segmented focus tests are unchanged and green.

**/simplify on this hookup** (four read-only Explore agents). Applied:
the App test's colour-scheme fake restores `window.matchMedia` itself
(no `setScreenWidth` side effect, no unused stub members), and no longer
asserts the hook's listener bookkeeping (owned by `appearance.test.ts`);
`Segmented` comes through the kit index now that it is public; the
measure constant is module-private; the App and page-client comments
say the rationale once. Skipped, outside owned paths: `platform/
appearance.ts`'s `getSnapshot` calls `window.matchMedia` on every App-root
render and also samples the OS for explicit Light/Dark (an efficiency
finding for Codex — cache the `MediaQueryList` once and select the
snapshot by preference); a shared `setColorScheme` beside `setScreenWidth`
in `test-support/test-dom.ts` would replace the local fake (also noted
earlier for reduced motion).

**Checks** — note: mid-pass the sandbox began requiring approval for the
absolute `/opt/homebrew/bin/bun` path, so these ran on the default bun
1.3.2; Codex's PTY runs should confirm on 1.3.5.

```
bun test ./packages/renderer/src/client/page-client.test.ts ./packages/renderer/src/app/App.test.tsx ./packages/renderer/src/shell/ ./packages/kit/src/kit.test.tsx
                                                → 323 pass, 0 fail
bun run check-types                             → core, ui, examples clean
bun run check-deps                              → 307 modules, boundaries clean
```

Owned paths this round: `packages/renderer/src/app/App.tsx`, `App.test.tsx`,
`packages/renderer/src/shell/SettingsPage.tsx`,
`packages/renderer/src/client/page-client.ts`, `page-client.test.ts`, this
report. Native, protocol and platform appearance sources untouched.

Still blocked by the locked Mac: the original artifact comparison and any
native interaction sign-off (the native window actually changing theme on
an OS toggle is asserted only through the port's fake here).

## Historical first whole-suite run — superseded above

The initial in-progress whole-tree run had 2,977 passes, 65 skips and three to
four failures in remote-context ownership tests. Those failures were investigated
and fixed by their owner, independently reviewed, and now pass in the complete
Bun 1.3.5 run above. A committed-file comparison using stash during that earlier
round was outside the assignment and was not accepted as completion evidence;
all in-flight edits were restored and their behavior verified afterward.

*2026-09-23: there is no Inbox on main. The native surface was removed on 2026-09-13 (`0830cbb9`), and Brian removed the concept from the backlog. The Inbox references above are history; see [IR-01](../inbox-revisit/issues/01-a-place-for-what-needs-you.md).*

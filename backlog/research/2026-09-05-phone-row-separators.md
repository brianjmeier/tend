# Phone row separators — TDA-07 (UX-08 follow-up)

> *Written by Fable 5.1 (High) on 2026-09-05 as the builder's evidence for one
> bounded kit-row fix, one /simplify pass, and one review correction. Codex
> reviews independently; nothing here closes a card.*

## What the row actually did at phone widths

Measured in headless Chromium (`bun run measure`, viewport 390×844) on the
harness `visual.html?state=shell&layout=g6intake` — the Workers page, whose
rows are the kit `Row` via `examples/ui/session-rows.tsx`; the default
interior (`DefaultContextView`'s `SessionRow`) is the same component.

The JSX printed **no** middle dot anywhere. The "settled··2h" the audit saw is
the ⋯ (More) icon drawn under the age:

- The phone grid declared seven tracks, `14px minmax(0,1fr) auto 0px 0px 40px 28px`,
  and hid the hand and chip spans with `phone:hidden` (display: none).
- An element with `display: none` is not a grid item, so auto-placement skipped
  the two hidden spans. The age landed in track 4 (0px) and the verbs span in
  track 5 (0px); the 40px and 28px tracks stood empty at the right edge.
- Before: word "settled" ended at x 270; age "2h" sat in a 0px box at x 278; the
  ⋯ button (24px, in a 0px flex-end box) ran x 262–286 with its 13px icon at
  x 267.5–280.5 — two of its three dots showed between the word and the age.
- `phone:size-7` on the ⋯ never applied: `IconButton` sets the box as an inline
  style, which wins over the class.

## The fix (`packages/kit/src/rows.tsx`)

- `Row` reads the screen once (`useScreen().kind === "phone"`, the kit's
  existing pattern in `intake.tsx` / `overlays.tsx`). The phone's items and
  tracks are chosen in one place, so they cannot drift apart.
- On the phone the row is four items in four tracks,
  `14px minmax(0,1fr) auto 28px`: dot · name · one meta cell · ⋯. The meta
  cell is the word, a faint `·`, and the mono age — the dot and the age only
  when the age is non-empty (a session with no `createdAt` prints no dangling
  dot). The hand, the chips, the desk's age cell and the hover verbs are not
  rendered on the phone at all.
- The ⋯ gets `box={phone ? 28 : 24}`; the dead `phone:size-7` class is gone.
- Desktop is untouched: the seven aligned tracks, hand, chips, right-aligned
  age, hover verbs and the authoring API (`RowProps`) are as before.

After, same harness and viewport: tracks resolve to `14px 220.31px 63.69px
28px`; the meta cell "settled·2h" spans x 270–334; the ⋯ is 28×28 at x 342–370,
flush with the 12px right padding. Exactly one dot per row. The desktop
`s2contexts` layout at 1440×900 still resolves `14px 120px 110px 60px 150px
40px 74px`.

## /simplify pass (one, applied)

Four read-only reviewers (reuse · simplification · efficiency · altitude).
Applied: one idiom for "not on the phone" (render nothing, no `phone:hidden`
or `phone:opacity-100` overrides racing JS); the phone grid template sits
beside the children it holds; the word and the age are one meta cell. Skipped
as out of this slice's files or API: moving `SidebarRow`/`SidebarSection` off
their `phone` prop, a `usePhone()` or phone-floor inside `IconButton`
(`screen.ts` / `primitives.tsx`), a shared `·` joiner for `PrRow`/`LinkedCard`,
a `design-system.css` comment clause, and passing `phone` as a `Row` prop
(changes the authoring API).

## Review correction: no global substitution in tests

The first version added a `kit.test.tsx` case that drove `setScreenWidth()`,
which swaps `window.matchMedia` globally — against the no-global-substitution
rule. That test is removed; `kit.test.tsx` carries no TDA-07 addition and all
pre-existing tests stand. In its place the regression is a real-browser
script, `tooling/verification/phone-row.mjs` (Playwright, already installed;
the visual harness, already there):

```text
bun tooling/verification/phone-row.mjs [url]
  default url: http://127.0.0.1:5199/visual.html?state=shell&layout=g6intake
```

One mounted page walked 390 → 1440 → 390 by real viewport changes. It finds
the fixture's "rank worker" list row by role and name (the list's row, not the
sidebar's: only the list row carries a ⋯) and reads the DOM — no fixture,
module, global or callback is touched. Asserts, on each phone pass: exactly
one `·` in the row; the age (`14m`) has positive width and sits inside a
positive-width meta cell; the ⋯ is 28×28 at opacity 1, starts at or after the
meta cell's right edge and ends inside the row; no hand ("ranking by project
now") and no chip ("monorepo") on the page. On the desk pass: zero `·`, the
hand and the chip visible, the ⋯ 24px. Last, a real click on the ⋯ waits for a
`menu` role and checks the row is still on the page and no "Message" composer
appeared — the ⋯ opens its menu, never the session. The browser closes in
`finally`; a failing check prints each failure and exits 1.

## Checks run (final)

```text
bun tooling/verification/phone-row.mjs (harness on 127.0.0.1:5199)         → ✓, twice
bun test packages/kit/src/kit.test.tsx packages/kit/src/intake.test.tsx   → 39 pass, 0 fail
bun run check-types:core                                                  → clean
bun run check-types:ui                                                    → clean
bun run measure …?state=shell&layout=g6intake … 390x844                   → tracks / cells / ⋯ as above
bun run measure …?state=shell&layout=s2contexts … 1440x900                → desktop tracks unchanged
bun run shot … 390x844 → .cache/tda07-before-phone-workers.png · .cache/tda07-after-phone-workers.png
```

## Remaining visual evidence

- Root compares native phone playback / screens against the ProposalsShell
  artboard (TDA-07); the harness PNGs above are the builder's view, not that.
- Tablet (700–1099) keeps the desktop row; not re-measured here.
- The `.cache/` PNGs are gitignored throwaways. The harness the script needs
  is `bun run dev -- --port 5199 --strictPort --host 127.0.0.1`; the one
  started for these runs was stopped afterwards.

Root verification: real browser regression passed, plus 39 focused tests with
149 assertions and no failures. Logs: `/private/tmp/tend-phone-row-root-browser.log`
and `/private/tmp/tend-phone-row-root-tests.log`. Independent review is clean.

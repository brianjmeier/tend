# Build skew on screen — captures for sign-off

Queue item §0 of `HANDOFF.md` (2026-07-26), settled decision 4 — the build
fingerprint. Harness: `visual.html?state=build-skew` / `…-dark` for `01`–`02`
and `visual.html?state=home-build-skew` / `…-dark` for `03`–`04`, viewport
2160×1350 (captures are scaled). `03`–`04` are taken with Settings open, since
that is the only surface a remote home's state appears on.

Both fixtures take their sentences from the exported `LOCAL_BUILD_SKEW_ISSUE`
and `HOME_BUILD_SKEW_ISSUE` in `tauri-client.ts` rather than retyping them, so
what is captured cannot drift from what ships.

| | Light | Dark |
|---|---|---|
| The local daemon runs a different Tend build | `01` | `02` |
| One home on a foreign build beside one genuinely unreachable | `03` | `04` |

**Recaptured** after the two fixes described below. The first round of these
captures is what surfaced them.

## What the captures show

- **The local case names the state and the one action that resolves it.**
  `01`–`02`: a single line in the app bar, in the same critical slot
  `daemon-unavailable` has always used — "Tend's local service runs a different
  Tend build. Quit Tend and open it again to replace it."
- **No retry button beside it.** Retry re-bootstraps and re-probes, which cannot
  change which binary is on the far end — the same reason the ensure loop
  deliberately stops retrying a skewed home. Offering it here pointed at the one
  action guaranteed not to work, so for this code alone the affordance is gone.
  Every other unavailable code keeps it.
- **The canvas stays.** The snapshot the skewed daemon last served is still on
  screen underneath, which is what makes the sentence load-bearing: nothing else
  on the page indicates anything is wrong, because everything still looks
  normal. Without the line a person sees a canvas that has quietly stopped
  moving.
- **Two unreachable homes now say different things.** `03`–`04`: `devbox` is on
  a foreign build and `ci-box` is genuinely down. Both rows still read
  `UNREACHABLE` with a red dot — that part is accurate, they *are* both
  unreachable — and each now carries its own reason underneath, in the critical
  tone, sharing the provisioning block's inset so a home with both reads as one
  column.
- **A connected home carries no issue line at all**, so the section stays quiet
  when nothing is wrong.
- **Dark is not a second design.** `02` and `04` are the same treatments through
  the theme flip, with no separate styling.

## What the first round found

These captures were taken before the fixes, and the pair is why both exist.

A home's `issue.message` was rendered **nowhere**. `TendHomeView.issue` was
decoded, carried through the canvas merge, and asserted in
`tauri-client.test.ts` — and `App.tsx` had no site for it. The only
`issue.message` sites were the app bar, the session card and the context region.
So `devbox` and `ci-box` were pixel-identical rows: same dot, same
`UNREACHABLE`, same `Set up`, and the skew sentence unreachable to a person.

That gap predated the fingerprint and the fingerprint inherited it. Skew was
distinguishable from corruption in the client state and the retry loop correctly
stopped for it — and someone in Settings still could not tell "different build"
from "box is down", which is the exact misreading the work exists to prevent. A
promise kept in client state and broken in the only surface a person consults is
not kept.

The fix renders `view.issue.message` **for any home issue**, not for skew alone:
every home issue had the same problem, and a skew-only fix would have left the
hole open under the next code. `App.test.tsx` pins it with two homes that are
both unreachable for different reasons, so the test fails if the two ever
collapse back into one indistinguishable row.

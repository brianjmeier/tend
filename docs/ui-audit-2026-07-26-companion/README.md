# A companion's failure on the session's card — captures for sign-off

Queue item 2 of `HANDOFF.md` (2026-07-26), P2. Harness:
`visual.html?state=companion` and `…-dark`, viewport 2160×1350 (captures are
scaled). Workers holds three sessions: one whose companion is working, one
whose last consult failed, one with no companion at all. The two working
sessions are the point of the capture as much as the failing one.

| | Light | Dark |
|---|---|---|
| A failed consult beside two sessions that are fine | `01` | `02` |

## What the captures show

- **Invisible until it fails.** There is no companion chrome anywhere on this
  canvas. `Add buy endpoint` has a healthy companion and shows nothing but its
  own agent status; `Add cancel endpoint` has no companion and is
  indistinguishable from it. A companion earns pixels only by failing.
- **One line, on a surface that already exists.** The failure reuses the
  session card's issue line — the same slot `zellij-unavailable` has always
  used, in the same critical voice, with no new component and no new region.
  The card's `needs you` chip follows from the issue exactly as it already did.
- **It says what happened and what happens next.** "A companion agent for this
  session could not answer. The next consult will try again." Which companion
  and why are diagnostics, not canvas copy — they ride the failed effect the
  context author is already holding. The line clears the moment any consult for
  that session answers.
- **The transport keeps precedence.** A session whose zellij state is gone
  shows *that*, not the companion line; a companion that cannot answer while
  the session's own transport is missing is the smaller of the two facts.

## Open for Brian

- The line does not name the companion. With one companion per session that
  reads fine; if a session ever runs several, the line would have to say which,
  and that is a copy change, not a structural one.
- Nothing on the canvas retries a failed consult by hand — the next consult the
  context makes is the retry. Worth revisiting once a companion exists in
  anger, which is the same condition §5 of the design put on the whole
  visibility decision.

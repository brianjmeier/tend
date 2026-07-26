# A companion's failure on the session's card — captures for sign-off

Queue item 2 of `HANDOFF.md` (2026-07-26), P2. Harness:
`visual.html?state=companion` / `…-dark` for `01`–`02` and
`visual.html?state=companion-transport` / `…-dark` for `03`–`04`, viewport
2160×1350 (captures are scaled). In `01`–`02` Workers holds three sessions: one
whose companion is working, one whose last consult failed, one with no
companion at all. The two working sessions are the point of the capture as much
as the failing one.

| | Light | Dark |
|---|---|---|
| A failed consult beside two sessions that are fine | `01` | `02` |
| A missing transport and a failed companion on one session, beside a companion failure alone | `03` | `04` |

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
- **The transport keeps precedence, and the two lines can never both appear**
  (`03`/`04`). A session carries exactly one issue — `SessionView.issue` is a
  single field, so this is not a layout preference the renderer could change
  its mind about; the daemon picks before anything reaches the wire. The rule,
  stated plainly: *a companion failure claims the issue line only when the
  session has no other issue.* In `03`/`04`, `Add buy endpoint` has both a
  missing transport and a failing companion and shows only the transport line
  — its send affordance greyed out, because there is nothing to send to —
  beside `Add cancel button`, whose companion alone has failed. Both wear
  `needs you`, which is the honest signal: both want a human, for different
  reasons.

  What a reader should conclude when they see the transport line: nothing at
  all about the companion. It may be healthy, failing, or absent — that fact is
  suppressed, not reported, and it reappears on its own once the transport
  does. The precedence is test-locked in `runtime.test.ts` ("a missing
  transport keeps the issue line a failing companion would have taken"), not
  just illustrated here.

## Open for Brian

- The line does not name the companion. With one companion per session that
  reads fine; if a session ever runs several, the line would have to say which,
  and that is a copy change, not a structural one.
- Nothing on the canvas retries a failed consult by hand — the next consult the
  context makes is the retry. Worth revisiting once a companion exists in
  anger, which is the same condition §5 of the design put on the whole
  visibility decision.

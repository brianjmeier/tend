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

## What the captures show

- **The local case reads.** `01`–`02`: one line in the app bar, in the same
  critical slot `daemon-unavailable` has always used — "Tend's local service
  runs a different Tend build. Quit Tend and open it again to replace it." It
  names the state and the one action that resolves it. No new component, no new
  region.
- **The canvas stays.** The snapshot the skewed daemon last served is still on
  screen underneath. That is deliberate and it is what makes the sentence
  load-bearing: nothing else on the page indicates anything is wrong, because
  everything still looks normal. Without the line a person sees a canvas that
  has quietly stopped moving.
- **Dark is not a second design.** `02` is the same line in the same slot; the
  critical tone survives the theme flip without a separate treatment.

## The finding — the remote sentence has nowhere to go

`03`–`04` are the reason to look at this set. `devbox` is on a foreign build and
`ci-box` is genuinely unreachable, and **they are identical on screen**: same
red dot, same `UNREACHABLE`, same `Set up` button. `HOME_BUILD_SKEW_ISSUE`'s
sentence — "This home runs a different Tend build. Set it up again from Settings
to update it." — appears nowhere.

This is not a regression from the fingerprint work; it is a gap the fingerprint
inherited. `TendHomeView.issue` is carried in client state, decoded, and
asserted in tests, and **`App.tsx` never renders it**. The only `issue.message`
render sites are `state.issue` in the app bar (App.tsx:2060), the session card
(`:696`), and the context region (`:952`). A home's has no site at all.

So the fingerprint's promise holds in two of three places. Skew is
distinguishable from corruption *in the client state*, and the retry loop
correctly stops for it — that part is real and tested. But the person looking at
Settings still cannot tell "this box runs a different Tend" from "this box is
down", which is precisely the misreading the fingerprint exists to prevent.

Closing it is small — render `view.issue.message` under the row, in the slot
`settings-home__provision` already occupies — but it places new user-facing copy
in a dialog Brian has signed off on, so it is a design decision rather than a
mechanical fix, and it is left for that decision rather than taken unilaterally.
It is the same shape as the open queue item about context schema errors having
no wire to travel on: the better sentence exists and no one can read it.

## Smaller note

`01`–`02` still offer the circular retry affordance beside a sentence that says
to quit and reopen. Retrying is harmless — it re-bootstraps and re-probes — but
it is the wrong suggestion for this one code, and the button is generic to the
`connection-issue` slot. Worth a decision alongside the one above rather than a
silent exception.

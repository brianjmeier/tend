# A select starts unselected — captures for sign-off

Decision 2 of 2026-07-26. Harness: `visual.html?state=presented` / `…-dark` and
`?state=intake` / `…-dark`, viewport 2160×1350 (captures are scaled). The door
frames are a real drag: the pointer picks `PR #479 · payments retry` up out of
Workers and releases it over the Reviewers region, whose intake asks which PR
the arriving session should review.

| | Light | Dark |
|---|---|---|
| Region strip, author-preselected with `value` | `01` | `04` |
| The door, before anyone answers | `02` | `05` |
| The door, once the user has chosen | `03` | `06` |

## What the captures show

- **Nothing is chosen for you.** `02`/`05`: the door's `pull request` select
  reads `Choose…` and holds nothing. Before this, it read `#479 payments retry`
  — the top of a list nobody had looked at — and `Move` handed that to
  `onSessionArrive` as the user's answer. The question was answered by
  alphabetical accident. Now an unanswered select contributes no key at all, so
  a handler's `data?.pr` is `undefined` and the context can ask again, prompt,
  or accept quietly, which is what its own code already decides.
- **The author can still preselect, and says so.** `01`/`04`: Release Crew's
  `changelog` sits on `full` because the context wrote `value: "full"` beside
  its options. Same component, same renderer, both mount points — the difference
  is a word the author typed, not a rule Tend imposed.
- **`Choose…` is Tend's word, so it wears Tend's face.** It is machine print in
  the control face, like the field frames and `Move`/`Cancel` around it. The
  question above it (`which PR should this one review?`) and the field labels
  stay in the hand voice: the context is speaking there, Tend is speaking here.
  Two voices, unchanged.
- **The blank stays in the list.** `03`/`06` are after choosing `#481 settle the
  flake`. `Choose…` is still the first option, so a mis-click is takeable back —
  picking it again returns the select to answering nothing, rather than trapping
  the user in the first choice they brushed.
- **Nothing else moved.** Both regions, both cards, the margin notes, the
  panel's geometry and the checkbox/text-input beside the select are identical to
  the arrival-intake and CTA rounds. The only pixels that changed are inside the
  select.

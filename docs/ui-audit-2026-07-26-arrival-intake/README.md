# The question a context asks at its door — captures for sign-off

F5 / slice 2 of `context-ui-proposal.md`. Harness: `visual.html?state=intake`
and `…-dark`, viewport 2160×1350 (captures are scaled). Every frame is a real
drag: the pointer picks `PR #479 · payments retry` up out of Workers and
releases it over the Reviewers region, which keeps an intake asking which PR
the arriving session should review.

| | Light | Dark |
|---|---|---|
| The panel on release — no move issued yet | `01` | `04` |
| Answered: a chosen option and a typed instruction | `02` | `05` |
| Cancelled — the canvas is back exactly as it was | `03` | `06` |
| Move committed: the card is in Reviewers, mid-mutation | `07` | — |

## What the captures show

- **Two voices, one panel.** `REVIEWERS · ON ARRIVAL` is Tend's machine print —
  mono, uppercase, letter-spaced, muted. **Move** and **Cancel** are machine
  print too, but in the sans control face at sentence case, the way every other
  Tend button reads; design-qa's machine voice is "sans/mono print", and the
  controls take the sans half of it. Tend owns the commit, so both ends of the
  panel are Tend's. Between them, "which PR should this one review?" and the
  field labels are the context's own words in the hand voice (Caveat), drawn by
  `ArtifactRenderer` from a document the board compiler produced. Typed values
  stay mono, because the user wrote them, not the context. Tend never wrote the
  question and never chose where the fields go.
- **The door belongs to the region.** The panel hangs under the Reviewers
  header, centred across it, so the context keeps its own name, session count,
  and margin note visible above the question it is asking (`01`, `04`).
- **Nothing has moved.** In `01`/`02` the card is still sitting in Workers,
  which still reads `2 SESSIONS`. No transfer has been issued, so there is
  nothing for the daemon to know about and nothing to undo.
- **Cancel is honest.** `03`/`06` are pixel-for-pixel the canvas before the
  drag — same two sessions in Workers, same one in Reviewers, no residue on
  either region. Escape and clicking away do the same thing.
- **Move sends what the surface holds.** `07` is after the answered panel: the
  card has left Workers, landed in Reviewers, and wears the existing
  move-in-progress chrome (accent title, actions quiet) until the snapshot
  confirms. The typed answer rode the transfer to `onSessionArrive`.
- **Both themes carry it.** Dark takes the amber accent on Move and the focused
  field; light takes cobalt. Cancel takes the brick ink Tend already uses for
  the cancel in the session reply form.

## Open for Brian

- **Cancel is brick-coloured.** `.compact-action` defaults to `--error-text`,
  which is how the reply form's Cancel already reads — so this is consistent,
  not new. But on a benign "never mind" it is warmer than it needs to be. Say
  the word and it goes quiet.
- **The panel blocks the canvas while it is open.** Click-away has to catch a
  click somewhere, so a transparent full-viewport layer sits under the panel and
  reads any pointer-down outside it as Cancel. That makes it modal in effect
  while staying `aria-modal="false"` — it never steals focus from anything but
  the gesture that opened it. Decision 2 asked for click-away; this is the price.
- **An authored `button` or `ask` inside an intake renders disabled.** There is
  no action rail at a door — the commit affordance is Tend's own Move — so a
  context that puts one there gets a dead control rather than an error. The
  vocabulary that matters here is `note` + the input components, which is what
  both examples use. Worth a compiler warning if it ever bites.
- **A `select` sends its first option even if the user never touches it.** That
  is the renderer's existing behavior for bound selects, not something the door
  introduced, and it is why the reviewers example reads a `select` answer as a
  real choice. Flagging it because at a door it decides a move.

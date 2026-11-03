# UPK-337 — Words Brian typed in a lead's chat are confirmed by matching them, and a "not said" answer says why

ID: UPK-337
Status: done
Type: bug
Created: 2026-11-03
Project: upkeep

## Why

R-461 (report 186). On 3 Nov Brian typed in sandy-bear's chat: "Go on all three overnight lanes. Workers may push their own branches and open draft PRs, and hand them to the PRs station." sandy-bear quoted that in a Worker's brief. Pushes passed at 03:30Z and 03:31Z; a later push of two of its own branches was refused at 03:38Z as "said: false", so a mandate stopped while he slept and nobody could tell why.

### Cause

None of the three candidates. Read from the records on dev-brian: the conversation of sandy-bear's Safety reviewer (`sess-66c862e2-c3e5`) and the asking reviewer (`sess-d2a55082-d09f`).

| Time | Reviewer answered | Its quote | The asker heard |
| --- | --- | --- | --- |
| 03:30:17Z | `said: true` | his line | `said: true` |
| 03:31:23Z | `said: true` | his line | `said: true` |
| 03:38:46Z | `said: true` | two parts of his one message, with the two paragraphs between them dropped | `said: false`, "quoted words that are not Brian's own" |

- The reviewer did not judge afresh and refuse: it said true all three times, on differently worded claims.
- No line fell out: his order was in all of these questions, with 76 older lines left out.
- The missing reason field was not the cause, though it hid the cause. The reviewer never said false. `hear()` rejected the quote because `aroundQuote` matches contiguous text only, and the asking reviewer's own refusal shortened that to "said: false".

Every word quoted was Brian's, but the quote was not word for word. So a correct yes was lost to a model's copying. Matching the exact words in code removes that step.

## What

- `askBrianSaid` takes `quotedWords`. Eight words or more found in `brianLinesOf`, through every page, by `aroundQuote`'s match and no model, answer `said: true` with the quote, session and time. The caller's reviewer still judges whether the act falls inside those words.
- A quote not found, or a shorter one, goes to the reviewer's question as before.
- `brianSaid` takes a short `reason`. A false carries it, the claim as put and the lines still left out, also when the asking reviewer refuses in its own words. A yes whose quote is not Brian's says so, apart from a no.
- A false with lines left out and no `notShown` asks once more with the older lines. Only the lines that question showed can be quoted.
- Guidance: a Worker resting on a relay quotes his words exactly and names the session; a lead's brief marks them as his and names itself.

Tests: `stations/safety/brian-said.test.ts`, `brief.test.ts`, `stations/workers/arrival-guidance.test.ts`.

Size: reload.

## Comments

- Landed in the commit that adds this ticket.
- `sessions.transcript` refused sandy-bear's session (not a peer), so the records were read read-only over ssh, as the spec directed.
- Still open: a reviewer's quote that skips part of his message, with no `quotedWords` to match, is still refused, now with a reason that says so. The earlier refusal on tawny-stork's #4060 push was not examined.

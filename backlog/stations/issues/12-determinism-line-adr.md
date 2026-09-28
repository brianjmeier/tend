# ST-12 — The determinism line: an ADR for models in stations

ID: ST-12
Status: ready-for-human
Type: decision
Created: 2026-09-18
Spec: [Stations](../spec.md)
Was: new, from Brian's ruling of 2026-09-18
Difficulty: XS
Model: Brian (human)
Effort: low

## Problem

The PoC under `poc/dynamic-station/` asked a model to decide a station's rows:
plate, state, lead verb, words. The ladder reached 95/93% plate/state
agreement at 1.8 s p50 and 86% run-to-run (`EVAL.md`). The adversarial review
found the verb path live (`presentation.ts:81-86` turns `row.press` into a
⌘K verb; `auto-merge` runs `gh pr merge --auto` with no rule check), the eval
measuring agreement with the rules it was written from, and nothing preventing
a row from moving plate every 40 s all day. The Jev page recommended Depth A,
"ask Jev where the station decides".

Brian's ruling, 2026-09-18, overrides that page: determinism is a control
point. The text below is the ADR draft; Brian signs or edits it, then it goes
to `docs/adr/2026-09-18-determinism-line.md` and this ticket closes.

## Outcome

An accepted ADR every station, improver and tool ticket is written under, and
the Jev page's conclusion rewritten to match.

## Acceptance criteria

- [ ] Brian reads the draft below, edits, and it lands in `docs/adr/` with
  `Status: accepted`.
- [ ] `backlog/concepts.md` links it from "The line, where it is not yet
  drawn".
- [ ] ST-13, ST-14, ST-15 and ST-16 cite it; the canvas Jev pages read "words
  only".

## ADR draft

# Models decide nothing an `if` can decide

Status: proposed

A station's rows are a reading of facts: what GitHub says, what Tend
remembers, what a worker reported. The prs context reads them through
`SITUATIONS` (`examples/contexts/brian/contexts/prs/view.ts:187`): twenty-six
predicates, read top-down, the first that holds is the row; none is a text
judgment. A proof of concept asked whether a model could take that reading
over. It could, most of the time, in seconds, and differently on the next
tick. This record says where a model may stand in a station and where it may
not.

## Decision

1. **Determinism is a control point.** A model decides nothing an `if` can
   decide. Plate, state, the lead press, whether a row needs you, whether a
   verb is allowed: rules over facts, tested with fixtures. Where a station's
   rules are wrong, the fix is a rule, proposed as a diff a person reads, not
   a model reading the facts differently each tick.

2. **Models may write presentation words, grounded.** The state word and the
   second line on a row may be model-written, provided each line cites a fact
   path in the facts the station handed over, and code verifies the citation
   before the line is drawn. A line that cites nothing, or cites a path that
   is not there, is dropped and the rule's own words stand. A deterministic
   entailment check is preferred to a second model; a checker model is
   acceptable only where a judgment gates something and the check cannot be
   written.

3. **Judgments over unstructured input live in a worker, behind a rail.** A
   question no `if` can answer — does this diff exceed the ask, does the
   reviewer's comment stand — is asked of the worker that has the material,
   answers with a reason written to the ledger, and reaches nobody until the
   rail allows it. The landing judgment (`lib/landing-judgment.ts`) is the
   pattern: six criteria, a one-sentence `why`, read a week later by the loop
   that tunes them.

4. **Verbs are never model-chosen.** Tools take typed verdicts, checked
   against state before they act. A review tool takes `verdict:
   "approve" | "request-changes" | "comment"` as a parameter the rail checks;
   `approve` and `request-changes` are never separate free tools, so a model
   cannot call approve when the person wanted request-changes. The same for
   merge, push and post: one tool, a typed verdict, a rule that may refuse.

5. **Prefer removing mechanics over replacing decisions.** Where user code is
   long because the SDK makes it so (await, spawn keys, a store, board
   actions), the SDK grows a primitive (SDK-01, SDK-06, ST-08, ST-11). A
   model is not the answer to boilerplate.

6. **A per-station dial, default rules.** A station may declare `judgment:
   "rules" | "rules-with-words" | "model-assisted"`. Rules is the default and
   what the natives ship with. Rules-with-words is decision 2. Model-assisted
   is decision 3 with more of the station's verbs behind a human press. The
   dial never reaches a setting where a model picks a verb.

## Consequences

- The PoC's decider port stays as an improver of words, not a decider of rows
  (ST-13); its rules baseline is not a floor, `rowOf` is.
- Eval sets label against people and the ledger, not against the rules being
  replaced (ST-14).
- A station's authoring cost does not fall by replacing its table with prose;
  it falls by the table being short and the SDK carrying the mechanics.
- Jev, or any typed-question model, may one day answer decision 3's questions
  faster than a worker; it still answers inside the rail, with a reason, and
  never picks a verb.

## Comments

2026-09-18 — Filed from Brian's ruling of the same day into the Stations
project. Needs Brian: the text.

### 2026-09-22 — spec review

Spec: **complete**. Proposed status: **ready-for-human** (launch-critical).
Ranked **#14 (P0)** in the 2026-09-22 prioritization.
Assignment: XS · Brian (human) · low effort — The draft is fully written; only Brian's sign-off/edit is needed — an agent can create docs/adr/2026-09-18-determinism-line.md the moment it's approved.

Needs Brian:

- Brian reads, edits if needed, and formally accepts the ADR draft already written inline in the ticket.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

### 2026-09-23 — defaults taken (Brian: no preference)

Brian gave no preference on the four ST-13 questions, so the isolated
defaults stand:
- **ST-12:** the inline ADR draft is signed as written. It is copied into
  `docs/adr/` when ST-13 starts, and it can be amended later without touching
  code.
- **ST-13 scope:** step 1 only, the deterministic default face with no model
  and no endpoint. Step 2 stays in this ticket, unbuilt.
- **First customer:** tunnels only. Its view files are deleted, and its
  existing tests prove the same rows and verbs. Retrospective follows as its
  own PR only if tunnels lands well.
- **Order:** after the board's first wave has merged.

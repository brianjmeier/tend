# PRs click actions onto `tend.actions.invoke` — refactor plan

Status: plan for Brian (2026-10-09); to build once `tend.actions.invoke`
(arrow-semantics slice 1) has landed. Paths relative to `examples/stations/brian/`.

## How a click works today

1. A fixer or reviewer files `report { kind: "question", options }`. Each
   option carries a `press` (`push`, `approve`, `request-changes`,
   `mark-ready`, `convert-to-draft`, `guided`, `say`) that is checked and
   pinned at filing (`stations/prs/report.ts:26`, `:61-82`; prepared pushes in
   `store.ts:276`).
2. Brian clicks; the daemon admits one call, `choose { pr, option }`, as the
   person (`station.ts:241`), and journals it.
3. `store.choose` (`store.ts:487`) runs the press **in-process, as the
   station** (`OPTION_RUNS`, `store.ts:458`):
   - `push` pushes the prepared commit from the fixer's checkout, then
     **files a `pushed` report into the fixer's mailbox as if the fixer sent
     it** (`store.ts:439`, `io.fileReport`).
   - `approve` / `request-changes` call `postAs`; `mark-ready` /
     `convert-to-draft` call `actions.setDraft` — the bodies of the `post`
     and `set-draft` actions, without going through them. Only `choose` is
     journaled.
   - `guided` spawns a cheaper session.

## What moves to `invoke`

- **The forged `pushed` report.** Replace `io.fileReport(session, …)` with
  `tend.actions.invoke({ as: fixer, operation: "actions.<prs>.report", input: { kind: "pushed", head, why: "pushed on Brian's Push" } })`.
  It then passes the fixer's own grant and `report` validation and is
  journaled on-behalf, and the station stops writing into a session's
  mailbox under its name. Deletes `fileReport` (`io.ts:118`, `LaneIo` in
  `lanes.ts:33`).
  - Refusal (fixer archived, or moved off PRs): the push already happened;
    record it on the PR memory as today's fallback does and say so on the row.
  - `report` re-enters the station's own action from inside `choose`; it must
    not redraw twice or deadlock the store's write queue — test it.

## What does not fit as specified

The option presses are **person-origin**: the click's caller is Brian, and
`post`, `set-draft`, `push` are `access: "user"` (workers hold only `fix`,
`send-review`, `report`, `babysit`, `lib/worker-capabilities.ts:24`). Acting
as the worker would be the wrong, weaker authority. So today's `invoke`
(act as a held session) does not cover them.

### Decision for you

- **A. Leave the presses in-process.** One journaled `choose` per click,
  the press named in its input. Smallest; the journal says "choose option 2
  on #812", not "posted an approval".
- **B. Sub-calls under the click.** Extend `invoke` with
  `as: { caller: "parent" }`, allowed only inside an action run: the
  sub-call is admitted with the parent call's caller and grants and
  journaled as a child of it (`parent: <call id>`). `choose` then invokes
  `post`, `set-draft`, `push` for real; the journal shows "choose → post
  APPROVE on #812". Deletes the direct `postAs` / `setDraft` calls from
  `OPTION_RUNS`; `confirm` actions (e.g. `close`) stay refused.
  Core change on top of slice 1; generic (any action that dispatches other
  actions benefits).

My lean: **B**, because "what did my click actually do" is the
journal's job, and it removes the second, unjournaled path to `post` and
`set-draft`.

## Found in passing — not about invoke

`asHand` (`stations/prs/station.ts:157`) uses `handOf`
(`lib/caller.ts:14`): an **agent whose session is not one of PRs' own
counts as the person**. So an agent of another station holding a delegated
grant for `choose` passes "Only a person can approve pushing a held fix" and
"Only a person sends a pick to a cheaper model". Whether that is intended
(the lead path relies on delegated grants) or a hole is yours to say; the
fix would be to treat only `caller.kind === "user"` — and the lead's
transcript-checked hand — as the person.

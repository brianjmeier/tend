ID: AFTER-182
Status: done
Landed: 22aa4e0196
Type: bug
Created: 2026-12-01
Project: upkeep
Spec: [After the first install](../spec.md)

# A sent comment can be deleted, and resolved ones cleared, as before Gardens

**Why**: 1 Dec, his words on commenting: "We should copy this exactly as it was on the pre gardens version". His standing rule of 18 Nov is that what the old app had comes over whole, and a gap is a defect. AFTER-181 ports the mode, pins, composer, panel and bar. These two verbs follow here, ruled out of that lane on 1 Dec so the mode reaches him sooner.

**What**: As the old app did it (`origin/backup/main-before-gardens`):
- **Delete a sent comment.**
  - It was the person's press alone: `board.comments.delete` called `requirePerson`.
  - The Tendy was told nothing. The thread was simply gone from what it reads.
  - A Tendy's tools gain nothing.
- **Clear resolved.**
  - A press in the panel, under the Resolved group. It did not ask first.
  - It moved every resolved comment of the board into the board's comment history. Nothing was destroyed.
  - It could be called by the person, by the owning or linked session (the Tendy), and by a station (UPK-480).
  - Here: the person's press, plus the Tendy's session if the old access is kept. Rule on that before building.

**How**: Add the two verbs where threads are kept, beside `resolve` and `reopen`:
- **Protocol:**
  - `packages/protocol/src/procedures.ts` and `comments.ts`.
  - The fixtures `procedure-inputs.json` and `procedure-answers.json`.
  - Their tests, including `procedures.test.ts`.
- **The daemon's store:**
  - `apps/daemon/src/comments/index.ts`, next to `resolve`.
  - A kept history for cleared threads.
  - The wiring in `apps/daemon/src/compose.ts`, with `index.test.ts` and `compose.test.ts`.
- **Offered and waiting:**
  - `packages/view/src/offered.ts` and `waiting.ts`, with their tests.
  - `apps/daemon/src/machines/waiting.ts`.
- **The fake:** the fake client's script, with the same contract clauses as the store.
- **Roles:** `roles/builder` and `roles/gardener`, only if the session's clear is kept.
- **Toolkit:** `toolkits/board`, only if the session's clear is kept. `board.threads`, `reply`, `resolve` and `reopen` keep their words.
- **The presses:**
  - Delete on a sent thread in `apps/app/src/comments/thread.tsx`.
  - Clear resolved in `comments/panel.tsx`.
  - Their answers in `apps/app/src/answers.ts`.

Test first, per verb. Estimated at about 200 lines with tests: over the 150 the 181 lane allowed.

**Known flaw, kept from the old app:** on a narrow screen a pin stands where it was pressed, on the page's words (pin 1 over "Invoice" at 390 px), as the old app's `pinPlace` did at every width.

- 2 Dec, 10:47 (FD-R424): in build in the comments panel's lane (AFTER-219). Ruled: delete and clear are the person's press only; the old access for a Tendy's session is not carried and no role gains a tool. Both move threads into a kept history in the daemon's store, so nothing is destroyed and neither press asks first. A view of that history is not built.
- 2 Dec, 12:31 (FD-R434): on main with the comments panel: delete one, clear the resolved, into a kept history. The history has no view yet (AFTER-226).
- 4 Dec: closed as landed. Brian, 4 Dec: "Close those 51." Evidence: 22aa4e0196.

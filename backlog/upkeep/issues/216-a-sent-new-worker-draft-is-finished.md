# UPK-216 — A sent New worker draft is finished: the next New worker press starts a new Worker

ID: UPK-216
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-323 (report 191). Brian pressed New worker, sent a first message (Worker A started), pressed New worker again and sent a second message: it went to Worker A and no new Worker started. In `examples/stations/brian/stations/workers/new-worker.tsx` the module-level pending draft was left at handoff `held` with A's session after the first message was delivered; it was cleared only once A stopped being an open draft and only while the desk was mounted. The next press reached `beginNewWorker`'s early return, and `NewWorkerDesk` rendered A's Conversation as "the new worker".

## What

- `land()` finishes a draft whose first message reached its Worker: it opens the Worker's page and clears the pending draft in the same step (`finish`). A draft that only held typed words in its session's composer stays a draft, as today.
- A finished Worker's session is never picked again as the standing draft, even while the drawn drafts still list it.
- `beginNewWorker`'s early return no longer applies to a held draft whose Worker has started; `NewWorkerDesk` never renders a started Worker's Conversation.
- Tests in `tend.view.test.tsx` ("New worker at the press"): send, press New worker again → a fresh empty draft, a second `newWorker` with a new requestId, and the second message goes to the new Worker, never to A; an unsent draft left for another page stands again with its words; a refused first send keeps its words and opens the Worker only after delivery.

## Comments

- Landed in the commit carrying `R-323 · UPK-216`. Size: reload.

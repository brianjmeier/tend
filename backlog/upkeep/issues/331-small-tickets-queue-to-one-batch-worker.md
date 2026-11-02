# UPK-331 — Small tickets queue to one sequential Worker and one PR, agents can compact themselves, and each Worker records its tickets

ID: UPK-331
Status: done
Type: bug
Created: 2026-11-02
Project: upkeep

## Why

R-453 (report 268). Brian: "We have too many workers that makes this hard to manage. I would prefer us having less workers doing more sequential work with compaction points (we should allow agents to auto-compact themselves with a tool call)." The 2 Nov audit found 29 small follow-up tickets in the active cycle and 371 Workers in folders. Each ticket got its own Worker, checkout, install and PR, an agent had no verb to compact itself, and the listing returned 105 of 371, so a ticket was matched to its Worker by title.

## What

- **Batching.** Backlog judges a ticket small (`stations/backlog/batching.ts`) when its title starts "[Follow-up from", it has the follow-up label (Linear labels are now read onto the ticket), or its estimate is 1 or none, and asks Workers to batch it on its project. Workers (`lib/worker-batches.ts`) joins an open batch on the same project and repository with room and no PR yet, opens a new one under the cap, or leaves the request pending. A ticket queued after launch reaches the Worker as one message, once. Each ticket keeps its own Backlog handle, and a batch Worker's report names the ticket it is on. The lead sees the queue in `overview` and on its board "Batches of small tickets" (`lib/batch-page.ts`). Settings: `batchSize` (5), `batchesPerMachine` (2).
- **Self-compaction.** `sessions.compact({ keep })` is an agent's own verb: a call naming another session or from the person is refused. An agent always calls it from inside a turn, and compaction cannot run during one, so the call arms a compaction that runs when the turn ends, through the same configure the person's setting uses, with `keep` as the instruction (Claude Code `/compact <keep>`, pi `customInstructions`; Codex and OpenCode take no instruction). Tend then tells the agent to carry on with the note, so the note survives on every program, and says so if the compaction failed. It is refused when the program cannot compact, or one is already set or running. The batch brief carries the step only when the tend offers the verb.
- **Exact lookup.** A Worker's roster entry records `tickets`. `inspect({ ticket })` finds a Worker by id. The roster in brief answers every Worker, archived ones included, 50 at a time with `next` and `total`.

A batch whose PR is open takes no more tickets and no longer counts toward `batchesPerMachine`: the cap is on batches at work, so two PRs waiting on review do not hold back every small ticket.

Tests: `stations/workers/tend.station.test.ts`, `lead.test.ts`, `stations/backlog/backlog.test.ts`, `builders.test.ts`, `briefs.test.ts`, `lib/batch-page.test.ts`, `apps/daemon/src/conversations/conversation-host.test.ts` ("an agent compacting itself"), `transport/procedures.test.ts`, transport encode tests.

## Comments

Landed with the commit carrying this ticket (R-453 · UPK-331).

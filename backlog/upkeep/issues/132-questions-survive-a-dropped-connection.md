# UPK-132 — The Questions page keeps its questions, and half-typed answers, through a dropped connection

ID: UPK-132
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

R-210 (report 106). Brian's connection drops every few minutes under Mac load, and each time the Questions page emptied. `useOpenAsks.read()` (`packages/renderer/src/shell/use-open-asks.ts`) replaced the surface with `{phase: "failed"}` on any failed read, and `QuestionsPage` drew rows only for `ready`. A machine named unreachable lost its rows to a bare "Waiting for <machine>" line. `AskCard` kept the chosen and typed answers in its own `useState`, so they were lost when the card unmounted, for example while an answer was being sent. Brian: "even if that happens … I should not lose all my questions".

## What

- A ready surface carries `stale: {message, readAt} | null`. A failed read after a good one keeps the rows and sets `stale`. The page shows a quiet banner ("Can't reach Tend right now; these are the questions as of <time>.") with Retry and the failure as detail, above the same cards. Only a first read that fails with nothing read yet shows the failed state.
- Rows carry their host `machine`. Each `unreachable` entry keeps that machine's rows from the last read under "<machine> is not reachable right now; answers go through when it's back." Answering one is still tried, and a refusal shows on the card. A good read replaces everything and clears `stale`.
- Drafts live in the hook, keyed by `row.key` (`draftOf`, `setDraft`). They survive a re-read, a reconnect and a refused send, are cleared when an answer is accepted, and are pruned when the ask leaves a successful read.

Tests: `packages/renderer/src/shell/QuestionsPage.test.tsx` (stale keep and clear, an unreachable machine's rows kept, a draft surviving reads and a refused send then cleared on send, a first-load failure, a stale surface rendering its banner and cards).

Size: install.

## Comments

- Landed in the commit that adds this ticket. R-209 had not landed when this was built.

# UPK-355 — One self-compaction tool: sessions.compact runs once the session rests, and Workers drops compactMe

ID: UPK-355
Status: done
Type: bug
Created: 2026-11-05
Project: upkeep

## Why

R-482 (report 277), after R-467 and R-468. A Worker saw two tools for compacting itself: Tend's `sessions.compact` and Workers' `actions.workers.compactMe` (UPK-343). `sessions.compact` could leave its request stuck for good. `compactIfAsked` in `apps/daemon/src/conversations/conversation-host.ts` ran only when its gate held at turn end or at one settle path. Nothing tried again once a drain, program switch, usage-limit move or station action finished. The ask lived only in an in-memory map, so a restart lost it. It was never cleared, so every retry was refused with "A compaction is already set". Brian chose to fix `sessions.compact` and drop `compactMe`.

## What

Daemon:
- The ask is kept on the conversation's run record (`compaction: { keep }` in `state-document.ts`). It survives a move off the home account, a program switch, a re-adopt and a daemon restart, and it is cleared as the compaction starts.
- `compactIfAsked` runs wherever the gate's blockers clear. `resumeHeld` now runs on every gate release, after a switch, a usage-limit move or a station action, and it tries the compaction first. `drainHeld` also tries it first. A session moved off its home account compacts where it stands.
- When a rest would let held mail drain, the compaction runs first. Its carry-on note is put ahead of the held mail, so the turn that starts hears the note first and the mail after it. The ordering is documented at `carryOn`.
- A second `sessions.compact` before the compaction runs replaces the keep note. A call is refused only while a compaction is running.
- The `sessions.compact` catalogue description says so, and the generated Rust wire doc (`dioxus/.../gen/sessions.rs`) matches it.

Workers (`examples/stations/brian`):
- Removed `compactMe`: `lib/self-compaction.ts` and its test, the loop pass, the action and its title, the worker-capabilities grant, and the README section. An existing `self-compactions.json` is left on disk, unread.
- `COMPACT_LINE` and `BATCH_COMPACT_LINE` (`lib/worker-batches.ts`) name `sessions.compact`. They use the same gate as before: a tend whose sessions can be configured. The station cannot see a program's settings before the Worker launches, and the daemon refuses `sessions.compact` with a plain reason when the program cannot compact. babysit's own `sessions.configure` compaction is unchanged.
- The station calls no new daemon procedure, so the station code needs no feature detection.

Tests: `conversation-host.test.ts` ("an agent compacting itself": mail queued at turn end, second call replaces, refused while running, restart), `conversation-host-usage-limit.test.ts` (an ask during a move, moved and stayed), `stations/workers/tend.station.test.ts` (briefs name `sessions.compact`, no `compactMe`, a leftover `self-compactions.json`), `lib/worker-capabilities.test.ts`.

Size: install.

## Comments

- Landed in the commit that adds this ticket.

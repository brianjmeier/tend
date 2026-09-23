# Day station — build handoff

Status: ready-for-human (the questions below), then ready-for-agent
Created: 2026-09-23
Design: https://claude.ai/artifact/AvpvQoEwHqjS9qgETZfQGe (v41)
Ruling record: `~/.claude/projects/-Users-brianmeier-dev-tend/memory/tend-day-station-review-20260921.md`
Prototype baseline: `proto/day-station-codex` @ `784dddd4`
Depends on: CS-16, WC-13 (both filed; Brian's ruling: fix them in the same PR as Day)

## What you are building

A Tend station called **Day**. It draws one day as two lanes — your own blocks on the left,
the work Day delegated on the right — with a north per scope above them, `Later` and `Log`
plates below, and the hours down the side. It is a calendar you work on directly: you cut
blocks by hand or from `Later`, drag them to arrange the day, and what you arrange is written
to a Google calendar Day owns, so your phone shows the same day.

While you are at the keyboard it is only a page. When a meeting starts, **AFK** turns itself on
unless you refuse a corner prompt, and from then until you press **Back** each worker that comes
to rest gets a **double**: a session that reads that worker's transcript in chunks, answers in
your name through a door the daemon admits with a **grant**, or declines so the question waits
for you. Everything a double does is journalled, and **Catch up** is where you review it.

## Non-negotiables (rulings, not preferences)

1. **No agent on the page.** Day is decided render: rules, timers and a decider fill the words.
2. **Agents never learn where you are.** No presence in any worker's context. AFK changes *who
   hears a question*, nothing else. A worker is never told, never briefed, never pushed at
   except its own block ending or a north change it was named in.
3. **The north lives on disk**, read on demand through Day's `read`; never a paragraph in a prompt.
4. **AFK is the state**, not an arming switch: `off · on`, on = your doubles answer. Every meeting
   turns it on unless the prompt is refused; only **Back** turns it off.
5. **One double per worker**, spawned when that worker rests, rested (never killed) at **Back**
   after it finishes what it holds, retired with its worker.
6. **Rest is the only trigger**, and the double does its own reading — in chunks, from the last
   handled point, never the whole transcript into a context.
7. **A grant is an authority, not a field**: `{ id, sessionId, for: "user", issuer, resources,
   operations, epoch, state }`, minted by Day's code, resolved by the daemon on *every* call.
   Minting is never delegable. `by` stays truthful on the record so human-only gates
   (`confirmedAsk`) refuse a double unchanged.
8. **The ledger is written by the daemon**, not by the double, and never rides the message.
9. **Determinism**: timers, routing, ordering, eligibility and reach are `if`s. Only wording and
   judgement are the model's.
10. **No modals.** Popover, expand in place, or leave for a surface that already exists.
11. **Day and its doubles run on `dev-brian`**, beside Workers. Nothing crosses machines, so no
    grant is ever forwarded. Google OAuth and its refresh token live there too.

## Answer these before the slice that needs them

| # | Question | Needed by | Leaning on the page |
|---|---|---|---|
| Q1 | What does a **budget** measure — wall clock from the block's start, agent turn time, or tokens? Who sets it, and what happens at zero beyond one mail? | slice 1 | wall clock, set by the block's length, a report at zero |
| Q2 | The corner prompt's countdown | slice 3 | 18s |
| Q3 | Can a **meeting** be dragged in Day, or only your own blocks? | slice 1 | only your own — moving a meeting moves it for other people |
| Q4 | Does every hand-cut block write to Google, or only ones you mark? | slice 3 | every one; Day owns one calendar and writes only that |
| Q5 | Two-way conflict: a Day block edited in the calendar app between syncs | slice 3 | the calendar wins (it is the copy you looked at last) |
| Q6 | The opt-in word beside `access` for a delegable action | slice 4 | `delegable: true` |
| Q7 | Is `in review` attention? | slice 2 | no — unless the review is yours, and then it wears `needs you` |
| Q8 | Does the no-wake guarantee stay, given `sessions.send` revives? | slice 2 | withdraw it, or ask core for a send that refuses |

## Fix the design before you build from it

An audit found sixteen places where the page still says an older ruling. Five are executable
behaviour, not wording — an implementer following them builds the pre-v37 design:

- The routing table still requires the rail to be **armed** before a meeting starts AFK (v40 killed arming).
- The action sketch still has an `away` press, deleted at v39; `Take over` is the only press.
- A double is "retired when you press **Back**" in one place, "rested, retired with its worker" in another.
- The sequence diagram spawns a double **when a worker asks**; the ruling is **when it rests**.
- The credential is drawn twice: `{ kind: "agent"; sessionId; for?: {...} }` in one section, the
  seven-field grant record in another. The second is the ruling.

Also stale: "manager" and "stand-in" in the design's own prose (not just in quotes), the 104px
lead press, the return-queue question that the Fourth scene already answers, and a `report`
"one of three records" followed by four.

## Dependencies outside the design

| | What | Verified |
|---|---|---|
| D1 | **CS-16** — mail committed before a restart is never delivered | `apps/daemon/src/sessions/mail-delivery.ts:139` (the ticket says `:136`; it is 139 at HEAD) |
| D2 | **WC-13** — a replayed delegate request starts a second worker | `worker-launch.ts:214` vs `delegate-requests.ts:69` |
| D3 | A durable store the daemon may write (the ledger) | no store on the handle; `backlog/sdk-generality/issues/06-context-store.md` is `ready-for-agent`, unbuilt |
| D4 | The grant, end to end, plus an ADR | `packages/tend/src/context-config.ts:28-30`, `:47-71`; `packages/tend/src/handle.ts:95` |
| D5 | A scoped transcript read Workers exposes over its own sessions | seam exists: `packages/tend/src/handle.ts:479`; the wire route is user-only at `apps/daemon/src/transport/procedures.ts:431` |
| D6 | A published per-station projection (identity, machine, state, attention, revision, freshness, launch failure, retirement) | nothing publishes one today |
| D7 | A Google Calendar adapter + OAuth custody on dev-brian | nothing in the tree; `setting.secret` is rejected at `packages/tend/src/settings.ts:193` |
| D8 | Kit: hour rail, time band, and a `Suggestion` whose expiry differs from its dismissal | `packages/kit/src/overlays.tsx:808-822` — one `onDismiss` fires for ttl, ✕ and the press alike |
| D9 | A station-declared attention count, or Day drawing its own rows | `packages/renderer/src/shell/sidebar-model.ts:499-500` |

## Build order

**Slice 1 — the page, no agents, no calendar.** `stations/day/` drawing both lanes from its own
store: norths, blocks with budgets, Later, Log, and every press that touches only Day's store
(cut by hand, drag, Plan, Park, Later, Re-plan, Drop, Edit the north, Back-burner / Bring back,
Wrap up). `Start` delegates through `lib/requests` to Workers and stamps the slot. The AFK rail
draws and flips and routes nothing.
*Decide first:* Q1, Q3; the store schema; the action/input/description table; one ordering
comparator; the kit pieces; and **WC-13**, so `Start` cannot double-launch.

**Slice 2 — the projection, so Day sees reality.** Workers publishes it; Day reads it for
`accepted → started → failed`, outside work with **Adopt**, back-burner, `in review`, the lane
counts, and double retirement. Boundary-mail outbox lands here.
*Decide first:* Q7, Q8; the projection schema and path; the rest-**or**-dialog-waiting trigger
(a worker blocked on a permission dialog never reaches `rest` — `worker-projection.ts:113`); and
**CS-16**, since block-end mail is the first mail whose loss is a correctness bug.

**Slice 3 — the calendar, both ways, and the prompt.** OAuth on dev-brian; occurrence identity is
UID + original start; consumed-once starts; the eligibility filter; `calendar Nm old`; Day's own
calendar written on every hand edit; the corner prompt with its countdown, `Not now` and `Skip`;
the AFK band and **Back**. AFK changes the page and stamps a window; it still routes nothing.
*Decide first:* Q2, Q4, Q5; the `Suggestion` change; where the AFK note is written now that the
`Away` press is gone.

**Slice 4 — the double.** The slice the ADR belongs to: the grant, the daemon ledger and its
store, the Workers transcript and answer actions, the cursor discipline, Back's epochs, the
Catch up plate. Nothing before this needs a core change — slices 1–3 are authored station code,
and three real deliverables land before the protocol moves.

## Working rules

- `docs/rebuild-plan.md` is law; `AGENTS.md` is the contract. Behaviour-first TDD, plain `bun test`.
- Own only the paths in your task. Do not push, publish, or touch `~/.config/tend/`.
- Evidence: `bun run tooling/visual/fixture-views.ts`, `bun run dev --port 5199`, then
  `tooling/visual/shot.mjs <url> <png> WxH [--full]`.
- Brian reviews by screenshot. Draw the state you claim to have built.

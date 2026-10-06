# Day station — build handoff

Status: ready-for-agent
Created: 2026-09-23
Design: https://claude.ai/artifact/AvpvQoEwHqjS9qgETZfQGe (v51)
Build plan (user stories, flows, gaps): https://claude.ai/artifact/QFjtqqpgaGKYdczn3pQiHQ (v4) — read this one first; it carries the readiness review's corrections
Ruling record: `~/.claude/projects/-Users-brianmeier-dev-tend/memory/tend-day-station-review-20260921.md`
Prototype baseline: `proto/day-station-codex` @ `784dddd4`
Depends on: CS-23, WC-13 (both filed; Brian's ruling: fix them in the same PR as Day)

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
   *Reversed 2026-09-30 (Q1):* Day owns one standing assistant session, opened beside the page. It
   changes the day only through proposals Brian takes, and it may mail workers directly (Q3). The
   page itself is still decided render. See `docs/adr/2026-09-30-day-assistant.md` and plan §9.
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

## Brian's answers (2026-09-23) — all eight settled

| # | Question | Ruling |
|---|---|---|
| Q1 | What does a block's budget measure? | **No budget at all.** A block has a start and an end; boundary mail says the block is ending. `budgetLeftMin` is gone from `DayFacts`, and the headline no longer repeats the end — the row already shows the span. |
| Q2 | The meeting-start countdown | **18 seconds.** |
| Q3 | Can a meeting be dragged? | **Yes, with a confirmation** that names the cost — "Move Product sync to 14:00? 4 people are invited." — then Day writes it back to the calendar it came from. The only press on the page that asks before acting, because it is the only one whose consequences land on other people. |
| Q4 | Which hand-cut blocks reach Google? | **All of them**, into Day's own calendar (`Tend · Day`). |
| Q5 | Conflict between the calendar app and Day | **The calendar app wins** for Day's own events, and the edit it overrode is written to **Log** so nothing disappears without a line. |
| Q6 | The opt-in word | **`delegable: true`**, beside `access`. |
| Q7 | Is `in review` attention? | **Only if the review is yours** — then it wears `needs you` like anything else. |
| Q8 | The no-wake guarantee | **Withdrawn.** `sessions.send` revives what it delivers to (`packages/tend/src/handle.ts:450`); Day skips resting recipients as a courtesy, not a guarantee, and the page says so. |

Nothing is blocked on Brian. The remaining work is design reconciliation (below) and build.

## Settled since the handoff was written (2026-09-23)

- **Doubles, not managers; `doubled`, not `away`.** The rail keeps the label **AFK**; its meaning is
  *every worker is doubled*. The licence sentences say `doubled` so they survive per-agent doubling.
- **Escalation.** A double that cannot answer raises the corner strip, waits **1 minute**, then
  `local`/`shared` may take a sensible default while `product`/`architecture` wait for Brian. That rule
  lives in the double's prompt, not in code — reach is a judgement to be tuned, never an `if`. Phone
  push is out of scope, so the escalation only reaches him at the machine. A held question makes no
  further noise and appears at **Back**.
- **Catch up leads with what waits.** A `Waiting for you` group above `Answered for you`, each row
  carrying the reason the double already wrote; `Held` (beyond a guess, worker moved on) and `Declined`
  (two readings, worker standing still) are different words. Lead press **Answer**.
- **`Esc` does nothing** on the AFK prompt; refusing takes a click on **Not now**.
- **Block ends are attention, not enforcement.** The worker brief says *wrap up what you hold and say
  where you are — a recap, not a stop*. Agents may keep working past a block.
- **No dead-man's switch.** Brian: aim for a stable relay. The accepted risk is that a link drop inside
  an open window leaves doubles answering unreachable; relay stability is therefore a dependency of Day.
- **The record lives in Log**, which opens into it: the day's own events and every call a double made,
  one sequence, filters (`all · answered · held · declined · nothing needed`), and the days behind today.
  `Find it in the record` on a Catch up row opens Log at that line. Every line is the daemon's journal, so
  the record is complete by construction and Catch up is a view of its pending slice.
- **`resources` carries real worker ids from the first build**, even while the set is every worker.
- **Ship the meeting case.** One switch first; per-agent doubling and the incident call-to-action
  ("Focus on this" doubles everything else) are additive later — see the spirit section on the design page.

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
| D1 | **CS-23** — mail committed before a restart is never delivered | `apps/daemon/src/sessions/mail-delivery.ts:139` (the ticket says `:136`; it is 139 at HEAD) |
| D2 | **WC-13** — a replayed delegate request starts a second worker | `worker-launch.ts:214` vs `delegate-requests.ts:69` |
| D3 | A durable store the daemon may write (the ledger) | no store on the handle; `backlog/sdk-generality/issues/06-context-store.md` is `ready-for-agent`, unbuilt |
| D4 | The grant, end to end, plus an ADR | `packages/tend/src/context-config.ts:28-30`, `:47-71`; `packages/tend/src/handle.ts:95` |
| D5 | A scoped transcript read Workers exposes over its own sessions | seam exists: `packages/tend/src/handle.ts:479`; the wire route is user-only at `apps/daemon/src/transport/procedures.ts:431` |
| D6 | A published per-station projection (identity, machine, state, attention, revision, freshness, launch failure, retirement) | nothing publishes one today |
| D7 | A Google Calendar adapter + OAuth custody on dev-brian | nothing in the tree; `setting.secret` is rejected at `packages/tend/src/settings.ts:193` |
| D8 | Kit: hour rail, time band, and a `Suggestion` whose expiry differs from its dismissal | `packages/kit/src/overlays.tsx:808-822` — one `onDismiss` fires for ttl, ✕ and the press alike |
| D9 | A station-declared attention count, or Day drawing its own rows | `packages/renderer/src/shell/sidebar-model.ts:499-500` |

## Build order

**Slice 1 — the page, no agents, no calendar.** `examples/contexts/brian/contexts/day/` — with `lib -> ../../lib` as a symlink, the way every station is laid out; there is no `stations/` directory — drawing both lanes from its own
store: norths, blocks with budgets, Later, Log, and every press that touches only Day's store
(cut by hand, drag, Plan, Park, Later, Re-plan, Drop, Edit the north, Back-burner / Bring back,
Wrap up). `Start` delegates through `tend.requests` to Workers and stamps the slot. The AFK rail
draws and flips and routes nothing.
*Decide first:* Q1, Q3; the store schema; the action/input/description table; one ordering
comparator; the kit pieces; and **WC-13**, so `Start` cannot double-launch.

**Slice 2 — the projection, so Day sees reality.** Workers publishes it; Day reads it for
`accepted → started → failed`, outside work with **Adopt**, back-burner, `in review`, the lane
counts, and double retirement. Boundary-mail outbox lands here.
*Decide first:* Q7, Q8; the projection schema and path; the rest-**or**-dialog-waiting trigger
(a worker blocked on a permission dialog never reaches `rest` — `worker-projection.ts:113`); and
**CS-23**, since block-end mail is the first mail whose loss is a correctness bug.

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

- `AGENTS.md` is the contributor contract; read the relevant architecture and SDK documentation. Behaviour-first TDD, plain `bun test`.
- Own only the paths in your task. Do not push, publish, or touch `~/.config/tend/`.
- Evidence: `bun run tooling/visual/fixture-views.ts`, `bun run dev --port 5199`, then
  `tooling/visual/shot.mjs <url> <png> WxH [--full]`.
- Brian reviews by screenshot. Draw the state you claim to have built.

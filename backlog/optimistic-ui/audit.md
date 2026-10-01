# Optimistic UI audit — never hold the person hostage to a wait

Audited against origin/main `f20803b56` (alpha.59), 2026-10-01. Read-only; no source changed.

## In one breath

Tend already has the right model in one place: the chat composer takes your words at once, shows them, and delivers in the background (`packages/renderer/src/chat/chat-session.ts` `sendPrompt` → `whileBusy` → `drainWhileBusy`). Almost everywhere else a press turns into a leaf, a disabled button, or "try again". The fix is not a hundred local patches: it is **one kit intent model** (show the intended state now, reconcile with the snapshot, roll back on refusal), **daemon/station intent queues** so a second press composes instead of refusing, and **per-region skeletons** instead of page waits. Then rules and a guard so new code lands that way.

## 1. Inventory of user-facing waits

| # | Where (file:line) | What waits on what | Class |
|---|---|---|---|
| 1 | PRs Stop → `examples/stations/brian/lib/lanes/store.ts:391-394` `actions.stop` awaits `halt` → `io.workers.abort` (`:265-269`); row keeps `running` until the next `syncRoster` (`:176`) | abort RPC + a roster tick (up to 30 s loop) | **optimistic-safe**: mark the row "stopping" at press; the memory already has `reported: true` for this (`lanes/memory.ts:184-185`) |
| 2 | PRs Fix/Review while stopping → `store.ts:363` throws "still stopping. Try again…" | the person | **optimistic-with-queue**: record the press as `pending: "fix"`, run it when the stop lands |
| 3 | PRs verb press → `prs/verbs.tsx:86` `busy={state.busy}` via `useControls` (`packages/kit/src/view.tsx:512-525`); `pending-work.ts` projects "Pending fix" | the whole `actions.*` round trip (`pressing` in `prs/station.ts:87` = store + draw) | already half-optimistic for fix/review (`pending-work.ts`); **extend** the same projection to stop/mute/answer |
| 4 | PRs Draft switch `prs/desk.tsx:121`, Auto-merge | GitHub | Draft is optimistic (`pending-work.ts` `flipDraft`); Auto-merge **optimistic-with-rollback** — same path |
| 5 | PRs/Backlog Answer press `prs/desk.tsx:180-186`, `backlog/desk.tsx:303-329` composer `disabled={busy}` | the send | **optimistic-safe**: words into the row as "sent", like chat |
| 6 | Workers roster "running"/"stopping" word after the stop square → `SessionSurface.tsx:355` `abortRun` then snapshot | `conversations.abort` (`conversation-host.ts:4281`) + board snapshot | **optimistic-safe**: the chat model already renders `aborted` from the snapshot; the Workers row should wear "stopping" from the press |
| 7 | Workers Clear/Archive `workers/tend.view.tsx:131-138, 384, 639, 692` `disabled={clearing}` for every row | all archives in one batch | **optimistic-with-rollback**: hide the rows now, restore on refusal; per-row, not page-wide |
| 8 | Workers New worker `tend.view.tsx:330-345` awaits `prestart` before opening the desk | spawn | **optimistic-safe**: open an empty desk on the request id; the kit `RegionIntake` already waits on `start.run` (`kit/view.tsx:636-660`) |
| 9 | Stage Revive `packages/renderer/src/boards/Stage.tsx:239-247` `busy+disabled` "Waking…" | `sessions.revive` | **optimistic-safe**: show the pane in its connecting skeleton at once (chat already has `connection: "connecting"` → `seed`) |
| 10 | Day log/goal/north presses `day/tend.view.tsx:244, 483-506, 1342, 1445` `busy`/`disabled` | each action | goals/north edits **optimistic-with-rollback**; `fileGoalTicket` Dismiss "Wait for Backlog's answer" (`:506`) is a refusal to retire |
| 11 | Day calendar picker `day/calendar-picker.tsx:67-93` whole form `disabled={busy}` | Google | Save **optimistic**; Reload **must-wait** (it is a read) but should not disable the checkboxes |
| 12 | Refresh glyphs `prs/region.tsx:163`, `backlog/region.tsx:251`, `day/tend.view.tsx:1342` `disabled={refresh.busy}` | source read | **must-wait** for the read itself; the press should never disable — a second press coalesces (`lanes/store.ts:339-343` `tick` already single-flights) |
| 13 | Page skeletons `prs/region.tsx:177`, `backlog/region.tsx:259`, `workers/tend.view.tsx:94`, `day/tend.view.tsx:1287` — one three-row pulse for the whole station | first draw | **staged**: draw the chrome + last known rows; skeleton per plate |
| 14 | App reload `packages/renderer/src/app/App.tsx:338-345` `inert` + `aria-busy` over the region | view bundle swap | **must-wait** for the new bundle, but the old view should stay interactive until the swap |
| 15 | Transcript "show the rest" `sessions/Transcript.tsx:96`, segments `ConversationDetail.tsx:30-33` | page reads | already staged (head-first, `CONVERSATION_PAINT_BYTES`); keep |
| 16 | Shell settings: `ArchivePage.tsx:80-135`, `PhoneSettings.tsx:172-406`, `AccountSettings.tsx:146-206`, `RenameSessionDialog.tsx:61-69`, `UpdateSettings.tsx:89-92`, `BoardComments.tsx:354-622`, `SettingsPage.tsx:652-981` — `disabled={busy}` on every sibling | one RPC | rename/archive/restore/comment add/resolve **optimistic-with-rollback**; pairing, sign-in codes, update download **must-wait** (external secrets, native steps) |
| 17 | `DefaultStationView.tsx:165` `busy && disabled` on authored actions | action | **optimistic by default** once the kit model exists |
| 18 | Tunnels `tunnels/tend.view.tsx:27-63` one `busy` for the list | ssh | per-row **optimistic-with-rollback** |

Pattern: `useControls` gives every press a `busy` flag, and views then add `disabled={busy}` — which is exactly the hostage. `Press` itself never disables on `busy` (`primitives.tsx:259-261`) — the kit was right; the call sites were not.

## 2. Pieces to build on

- **Chat hold/drain** — `chat-session.ts:1167-1221`: `OutgoingMessages` keeps custody until the transcript witnesses the row (`outgoing-messages.ts:46-55`); `sendPrompt` shows the words at once; `drainWhileBusy` sends when the agent is free. Optimistic `busy` word on compaction (`chat-session.ts:1699-1725`) rolls back if the RPC fails. The compaction pattern is the rollback template.
- **`pending-work.ts`** (prs) — a view-local intent store with `project(rows)`, `observe(rows)` (settles when the snapshot shows the outcome), draft flips with rollback. It is the prototype of abstraction A; it just lives in one station.
- **Invocation ids** — every call may carry `invocationId`; the daemon replays stored answers (`docs/architecture.md:399-405`, `rebuild-plan.md:1016-1020`). Sends use it (`protocol/src/client.ts:657-668`); `dispatchAction` (`client.ts:851`) does not yet. Retries of an optimistic action become safe once it does.
- **Snapshots are authoritative, progress is paint** (`chat-session.ts` header) — the reconcile rule already stated.
- **Lanes memory** — `pending`, `reported`, `beforePress` (`lanes/store.ts:291-296`) are a daemon-side intent ledger; `tick` single-flights.
- **Kit `Wait`/`useWait`** (`kit/src/loader.tsx`) — the leaf never flashes under 300 ms and is paint only. Good for in-place status, wrong as a gate.
- Board stream snapshots + `apply-ops` give every region a last-known draw to keep painting.

## 3. Abstractions that make optimism the default

### A. `useIntents` in the kit (view layer, replaces ad-hoc `busy`)

`packages/kit/src/intents.ts`. An intent is "the person asked for X on key K at t". The view projects intents over the snapshot; the snapshot settles them.

```ts
type Intent<Row> = { key: string; kind: string; at: number; project: (row: Row) => Row; settled: (row: Row | undefined) => boolean; undo?: (row: Row) => Row }
const { rows, run, failure } = useIntents(draw.rows, keyOf, dispatch)
run({ key: `pr:${n}`, kind: "stop", input: { pr: n }, project: r => ({ ...r, session: { ...r.session, stopping: true } }), settled: r => r?.session?.running !== true })
```

`run` dispatches with a minted `invocationId`, keeps the projection until `settled` or refusal; refusal lands as `failure(key)` beside the row (today's `Refusal`), and `undo` restores. Two intents on one key compose (`stop` then `fix` = `[stop, fix]` projected in order), never refuse. `useControls` becomes a thin wrapper so existing callers migrate by deleting `disabled={busy}`. Generalised from `prs/pending-work.ts`; `pending-work` is deleted.

### B. Station intent queue (`lib/lanes` + a kit-side `defineStation` helper)

`actions.stop` returns as soon as the memory says `reported`/`stopping` and the abort is *issued* (fire the RPC inside the store's own scope, settle on the next roster sync). `press` while `isStopping` writes `pending: lane` and returns; `tickLane` already starts pending presses once `isBusy` is false. Delete the throw at `store.ts:363`. Rule: a station action **records the ask and returns**; the loop does the work; the draw shows the ledger. Workers gets the same by drawing `stopping` from the chat snapshot's abort request.

### C. Per-plate loading in the kit: `<Plate loading>` + `SkeletonRows`

`packages/kit/src/skeleton.tsx`: `SkeletonRows({ count, widths })` (moves the four copies into the kit) and a `useStaged(draw)` hook: `{ chrome: always, rows: lastKnown ?? skeleton, detail: lazy }`. Regions render the header, filters and the last draw instantly; only the plate whose data is absent pulses. The shell keeps the previous view interactive during reload (App.tsx `inert` only once the new bundle is ready).

### D. `dispatchAction` carries `invocationId`; the daemon dedupes

`protocol/src/client.ts:851` gains an optional `{ invocationId }`; `procedures.ts` threads it as sends do. This is what makes A's retries and B's "second press composes" safe without a station thinking about it.

## 4. First changes, ranked

1. **PRs Stop/Fix** — B in `lanes/store.ts` (`actions.stop` non-blocking, press-while-stopping queues) + A projection "stopping" in `prs/line.tsx`/`desk.tsx`. Tests: `lanes/*.test.ts` "press during stop lands after it".
2. **Workers stop square and roster word** — row wears "stopping" from the abort intent; Clear/Archive per-row optimistic with rollback.
3. **Kit `useIntents` + delete `prs/pending-work.ts`**; migrate `useControls` callers, remove every `disabled={…busy…}` listed in §1 that is not must-wait.
4. **`SkeletonRows` + `useStaged` in the kit**; four stations drop their copies; Stage Revive shows the connecting pane.
5. **`dispatchAction` invocation ids** (D).
6. Settings/BoardComments/Day/Tunnels sweep.

### Rules to add (`docs/design-system.md` "Adoption conventions" + `AGENTS.md` one line)

- A press never disables itself for its own wait. `busy` is paint; `disabled` is a fact about the world (no words, no target).
- Show the intended state at the press; the snapshot settles it; a refusal rolls back beside the row. Never answer "try again" for a state Tend itself will reach.
- A station action records the ask and returns; the loop does the work.
- One loader per region, never per page; keep the last draw under a refresh.
- Every mutation dispatch carries an `invocationId`.

### Guards

- `packages/kit/src/intents.gate.test.ts`-style source test (as `toast-wrap.gate.ts`/`design-adoption.test.tsx` do): grep view sources for `disabled={[^}]*busy` and `Try again` and fail with the rule's sentence; allow-list the must-wait sites by path.
- `useControls` deprecated with a type note pointing at `useIntents`.

## Open questions for Brian

- Should "stopping" be a Tend-wide session word (chat snapshot) or stay a lane memory fact? Snapshot is cleaner; it crosses the protocol.
- Stage Revive optimism: a failed revive on a phone with no daemon would flash a pane — acceptable with the refusal in the pane, or must-wait there?

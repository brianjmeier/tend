# IH-05 — A machine that is updating keeps its rows, frozen and read-only, and says so (S5)

ID: IH-05
Status: done
Type: task
Created: 2026-10-08
Priority: high
Blocked by: IH-01
Spec: [install-handover](../spec.md) §0 (the devbox's ~150 s), §2.6

## Why

After an install the devbox's rows vanish for ~150 s (alpha.83: Mac SIGTERM
13:47:12 → `station reconciliation failed` 13:49:40; alpha.85 148 s): the
new Mac daemon cannot read the old remote (`daemon-channel-client.ts:975-978`
refuses `remote-older`), the remote restarts (~19 s), then every station
re-syncs (`remote-stations.ts:1202-1210, 1537-1543`) while the relay is
refused (`:1891`). Meanwhile remote actions throw `MachineUnavailable`
(`remote-routing.ts:352-358`) and a remote conversation stream proxies to
nothing (`daemon-server.ts:1405-1415`). The frame says `Uploading the Tend
daemon to dev-brian…` (`packages/protocol/src/snapshot-merge.ts:196-199`)
and `ConnectionState` has no `updating` kind
(`packages/protocol/src/connection-state.ts:17-23`). D042's remote
transaction itself is right and stays.

## What

- A machine being upgraded reads `dev-brian · updating to alpha.86`, then
  `dev-brian · alpha.86 · loading 3 of 7 stations`, until the last owned
  station has activated.
- While it is `updating`, its last snapshot stays on the board, frozen and
  read-only: rows and cards remain, an action on one is refused with
  `dev-brian is updating to alpha.86`, no `remote-older` refusal is shown.
  A conversation on that machine shows the reader's own lost banner if its
  seven retries miss (architecture §6) and recovers on the next snapshot.
- The new Mac daemon restores the machine's last snapshot from the
  ownership ledger's retained bytes until the first fresh one arrives.

## How

- `connection-state.ts`: `{ kind: "updating"; from: string; to: string }`
  with its `describeConnectionState` words; `remote-machine-supervisor.ts`
  sets it when the provisioner judges `converge` (expose the judgment from
  `machine-provisioner.ts:1183-1185` through the supervisor's deploy
  callback) and `remote-stations.ts` clears it after the last declaration's
  `ownership.confirm` for that machine (`:1620-1629`), stamping `loading n
  of m` on each activation in between.
- `snapshot-merge.ts`: while a machine is `updating`, `setState` keeps the
  last-good snapshot and marks it `frozen`; the merged frame text is the
  updating sentence; `:196-199` words replaced.
- Retained bytes: the ownership ledger (`remote-station-ownership.ts`,
  `remote-ownership.ts`) keeps the last snapshot bytes per machine (bounded
  to the snapshot's own size cap) so a fresh daemon can seed the merger
  before contact; written on each accepted snapshot through the serialized
  ledger write.
- `remote-routing.ts:352-358`: when the machine is `updating`, the refusal
  sentence is `<machine> is updating to <to>` instead of `unreachable`.
- IH-01's re-sync stamps give the per-station timing these words display.

## Tests

- `packages/protocol/src/connection-state.test.ts`: the new kind describes
  itself as the words above; `snapshot-merge.test.ts`: an `updating`
  machine keeps its last rows, marks them frozen, and a later fresh snapshot
  replaces them; a fresh merger seeded with retained bytes shows rows
  before any stream.
- `remote-machine-supervisor.test.ts`: a deploy judged `converge` publishes
  `updating{from,to}`; adoption of an exact build does not.
- `remote-stations.test.ts`: the state clears only after the last owned
  station's confirm; `loading n of m` counts activations.
- `remote-routing` tests: an action on a frozen row is refused with the
  updating sentence.
- Renderer: `packages/renderer/src/boards` tests render a frozen row as
  read-only (no action press reaches the port).

## Done when

- `bun run test core machines ui` green.
- On the daily driver (Brian's press, after IH-04d): pressing Refresh to
  install keeps dev-brian's rows on the board through the whole re-provision
  with the updating words, and they go live again without a Reload.

## Ref

Spec §0 parts 1–3, §2.6.

## Comments

- 2026-10-08 (build agent): Landed as `feat(machines): a machine that is updating keeps its rows, frozen and read-only, and says so` and `fix(machines): an update never strands a machine, and its reads stay open`. `ConnectionState` gains `updating{from,to}` (with `loading n of m`); the provisioner exposes its converge judgment and the supervisor publishes `updating` while it deploys; `remote-stations.ts` stamps `loading n of m` per settled station and clears the state after the last one and the new remote's first snapshot (and whenever the stream fails, closes or parks after the deploy). The merger keeps the machine's last snapshot frozen under the updating words; state-changing actions are refused with `dev-brian is updating to alpha.86` in daemon routing and the renderer's region dispatch, while reads still pass. Each accepted snapshot is retained beside the ownership ledger so a fresh Mac daemon shows rows before first contact; forgetting the last station drops it. The first-contact frame reads `Connecting to dev-brian…`. Tests: `connection-state.test.ts`, `snapshot-merge.test.ts`, `remote-machine-supervisor.test.ts`, `remote-stations.test.ts`, `remote-routing.test.ts`, `remote-ownership.test.ts`, `remote-station-ownership.test.ts`, `machine-provisioner.test.ts`, `RegionView.test.tsx`. Left for Brian: the daily-driver check after IH-04d (Refresh to install keeps dev-brian's rows through the re-provision with the updating words, and they go live again without a Reload).

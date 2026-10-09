# IH-07c — A carried file the machine changed travels back through the station update tool (S8)

ID: IH-07c
Status: done
Type: task
Created: 2026-10-08
Priority: medium
Blocked by: IH-07b
Spec: [install-handover](../spec.md) §2.8 "Back to the Mac"; §5 items 2, 7

## Why

Brian: "yes, on the station update tool, like it already happens." The tool
is `stations.load` (`packages/tend/src/handle.ts:584-593`): `source: {
machine, directory, expectedManifest }`, `operation: { kind: "replace",
expectedStationId, expectedSourceDigest }`, `change: { subject, body }`;
from a devbox it rides the publication relay; the owner preflights the
digest (`apps/daemon/src/stations/station-load.ts:239-243, 271-282`), writes
the tree, records History (`station-change-log.ts`), and the Worker's card
holds the one press — *Allow replace · Refuse* (ADR 2026-09-16). Where it
is not literally "already": a replace lands only into
`<stationsRoot>/<destinationName>` (`station-load.ts:282` `destinationRoot:
{ directory: stationsRoot }`, `:147`), its snapshot uses the station-source
filter (dot-files refused, `handle.ts:677`), and a whole-tree proposal for a
one-line change would upload 24–30 MiB over the one IAP master while relay
replies cap at 128 KiB (`remote-source-publication-relay.ts:70`) and loads
are capacity-bounded (`station-load.ts:285`). Brian decided: one listed
subtree per proposal, the tool's whole-tree-by-digest shape kept.

## What

- A Worker on the machine, woken by the `carry-conflict` request (IH-07b),
  merges in the slot and calls `stations.load` with `operation.carried: {
  slot, path }` — `path` the listed subtree containing the changed files,
  `expectedSourceDigest` that subtree's carry digest — and a `change`
  message naming the files. Brian presses *Allow replace* once on the
  Worker's card; the owner writes the subtree into the station's `from` on
  the Mac (checkout dirty, nothing commits — as a station landing today);
  History gets the entry; the next carry sees the files already equal.
- A true conflict (the Mac also changed the subtree) is the tool's own
  refusal: the digest moved, the Worker hears it, re-reads the Mac's version
  (the next carry brings it, leaving the machine-changed files alone again),
  merges, re-proposes.
- The *Allow replace* card and the History entry name the resolved `from`,
  the subtree, the file count and the delta.

## How

- `handle.ts:590`: `operation: { kind: "replace"; expectedStationId;
  expectedSourceDigest; carried?: { slot: string; path: string } }` —
  `carried` requires `kind: "replace"`; the tool catalogue entry
  (`packages/tend` `TEND_TOOL_DEFINITIONS`) and `decodeTendToolInput`
  (`station-load.ts:236`) accept it.
- `station-load.ts`: for a `carried` replace, the destination root is the
  station's `from` for that slot joined with `path` (from the activation's
  declaration, `station-hosting.ts` exposes `carriedDeclarations(stationId)`);
  the preflight (`:271-282`) compares the subtree's carry digest (the
  owner's current `collectCarriedTree` digest for that subtree, IH-07a) to
  `expectedSourceDigest`; the source snapshot uses the carry filter
  (`station-source-snapshot.ts`, `station-source-filesystem.ts`: symlinks
  skipped as in the carry, exec bits kept, dot-names allowed when the
  subtree's manifest lists them); the write lands the subtree atomically
  (temp directory + rename per file, as the station tree does); History
  (`station-change-log.ts`) records `kind: "carried"`, `slot`, `path`, the
  delta; the publication authority, relay and approval paths are unchanged.
- The Worker's existing verbs (`examples/stations/brian/lib/replacement-verbs.ts:3`
  `stationSource` / `replaceStation` / `landReplacement`) gain the `carried`
  argument in IH-07d; the daemon side here is generic.
- Renderer: the confirm ask for a `carried` replace (`draw.asks[]`,
  `about.kind === "station"`) shows `from`, `path`, file count and delta in
  the card (words only; the `check`/`x` glyphs already there).

## Tests

- `station-load.test.ts`: a `carried` replace with the current subtree
  digest writes exactly the subtree under `from`, leaves siblings untouched,
  records History with `kind: "carried"`; a stale digest is refused with the
  existing sentence; `carried` on `create` is refused; a subtree outside the
  manifest's listed paths is refused; a dot-named listed file is accepted
  and a symlink in the proposal is skipped and named in the receipt.
- `station-source-snapshot.test.ts`: the carry filter collects a subtree
  with exec bits and listed dot-names.
- `remote-source-publication-relay.test.ts`: a `carried` request rides the
  relay unchanged.
- Renderer card test: the ask names `from`, `path`, count and delta.

## Done when

- `bun run test stations machines core ui examples` green.
- In the acceptance world: a machine-side edit → request → `stations.load`
  carried replace → the owner's `from` has the file and History the entry →
  the next carry reports no conflict; a concurrent owner edit → refusal →
  re-propose succeeds.

## Ref

Spec §2.8 "Back to the Mac", §5 items 2, 7.

## Comments

- 2026-10-09 (landed): `stations.load` accepts `operation.carried: { slot, path }`
  on a `replace` (refused on `create`). The owner resolves the slot's `from`
  through `carriedDeclarations`, preflights the subtree's carry digest, reads
  the proposal with the carry filter (listed dot-names kept, exec bits kept,
  symlinks skipped and named in the receipt; only listed paths read, so a
  `node_modules` beside it never blocks), stages every file before renaming
  any, and refuses a symlink over an owner file. History records `kind:
  "carried"` with slot, path and delta; the Allow-replace card and History
  name `from`, path, file count and delta. Tests: station-load,
  station-source-snapshot, station-source-filesystem, station-hosting,
  station-discovery, tend index, shared-verbs, StationPage, and the
  acceptance `carry-back.test.ts` (machine edit → carried replace → History
  → next carry equal; concurrent owner edit → refusal → re-propose).
- Left for Brian: the same round trip on the installed app against a real
  devbox (installed-app QA); the Worker verbs gain `carried` in IH-07d.
- 2026-10-09 (fix): a carried replace lands only from the person or as a publication whose grant's `peerMachineId` is the machine the carrying station runs on (`carriedDeclarations(...).machineId`, from the remote coordinator's `machineForStation`); another machine's publication or a local station is refused and writes nothing.

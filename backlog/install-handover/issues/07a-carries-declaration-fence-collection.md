# IH-07a — A station declares the trees it carries; the owner collects and fences them (S8)

ID: IH-07a
Status: done
Type: task
Created: 2026-10-08
Priority: medium — first of four carry tickets
Blocked by: IH-06 (shares `station-hosting.ts`)
Spec: [install-handover](../spec.md) §2.8 "Declaration", "The owner-side fence", "Collection and bounds", "Fingerprinting cost"; §5 items 2, 5, 6

## Why

Brian's setup on the devbox (`~/dev/ai-sharing`) needed `ssh … git pull`
after every change because no station carries it; station source itself
already rides `host.sync` (`remote-stations.ts:1537-1543`). Brian decided:
Tend copies the setup over — a generic `carries` on the station, declared
from the station's `settings.json`, landing inside Tend's own state on the
machine, never touching the devbox checkout. The carried set cannot be
"everything minus dot-names": `~/.claude` is a symlink into
`brian-setup/claude-code/.claude/`, which holds ~3 GB of runtime state beside
the config that must travel; measured, `~/dev/ai-sharing` minus `.git` and
`node_modules` is 31,151 files / 3,282 MiB, minus dot-directories 3,671 /
29.5 MiB (90 % of the 4,096-file bound, `station-discovery.ts:278-279`),
`brian-setup/` alone 2,950 / 23.4 MiB; four non-dot symlinks exist and one
symlink fails a whole transfer today (`transferChanged`, `:312-327`).
`settings.json` rides every station replace (`station-hosting.ts:1218`,
sits out of the fingerprint `station-discovery.ts:56-57`), so a landed
change could point `from` anywhere — the fence must be the owner's.
Discovery hashes every byte of every tree on every 500 ms poll
(`station-discovery.ts:196-200`, `station-hosting.ts:546`): a 29.5 MiB tree
would cost ~60 MiB/s of reads.

## What

- `defineStation({ …, carries: [{ from, slot }] })`: `from` a path on the
  owner (absolute or relative to the stations root), `slot` a name. A
  `local` station with `carries` is refused at `defineStation`; two stations
  naming one slot are a duplicate claim.
- The carried set is what a `.tend-carry` manifest at `from` lists
  (gitignore syntax, allow-list; dot-names allowed when listed; `!` excludes
  within a listed subtree; optional `run:` lines, applied by IH-07b).
  Symlinks are skipped and surfaced; executable bits are recorded; bounds
  4,096 files / 64 MiB per tree.
- `from` must resolve under one of the daemon's `carryRoots` (daemon
  `settings.json`, never a station's) or the station wears `carry-refused:
  <from> is outside the carry roots` and activates without the carry. A
  changed `carries` declaration wears `carry-declared: <from> → <slot>,
  2,950 files` for one pass.
- The tree's digest joins the station's declaration so a change in it
  re-syncs like a source change (IH-07b); fingerprinting is by `lstat`,
  hashing only on change.

## How

- `packages/tend/src/station-config.ts:12-60`: `carries?: readonly {
  readonly from: string; readonly slot: string }[]` beside `machine`;
  `defineStation` (`:189`) refuses `carries` on a `local` machine and
  validates `slot` as `[A-Za-z0-9][A-Za-z0-9._-]{0,63}`; the station reads
  the pair from its own `settings` (`:26`) — the setup's business (IH-07d).
- `apps/daemon/src/stations/station-discovery.ts`: `collectCarriedTree(from,
  manifest)` — parse `.tend-carry` (reuse the ignore-matcher the transfer
  snapshot uses, inverted to an allow-list), walk listed paths, skip
  symlinks into a `skipped` list, record `mode & 0o111`, enforce the bounds
  (`:278-279`), return `{ files, digest, skipped }`; `fingerprintCarriedTree`
  by `lstat` (size, mtime, inode) with the content digest recomputed only
  when the lstat fingerprint moved. Both in the disposable discovery worker
  like the station snapshot.
- `station-hosting.ts`: at `evaluate` (`:1211-1256`) resolve each `from`
  (realpath) and refuse unless under a `carryRoots` entry (passed from
  `daemon-sidecar.ts`, read from the daemon's `settings.json`; the shell's
  settings schema in `native/tend-shell/src/desktop/settings.rs` gains
  `carryRoots: string[]`, default empty); narrate `carry-declared` for one
  pass when the declaration's `(from, slot)` set changed; narrate
  `carry-refused` and `carry-skipped`; publish the carried digests on the
  declaration for IH-07b; duplicate slot → `duplicateStationMessage`-style
  refusal.
- `packages/protocol/src/wire-vocabulary.ts:97` `FRAME_KINDS`:
  `carry-declared`, `carry-refused`, `carry-skipped` (one owner each in
  hosting; `carry-conflict` arrives with IH-07b).

## Tests

- `packages/tend` tests for `defineStation`: `carries` on `local` refused;
  bad slot refused; a valid pair accepted.
- `station-discovery.test.ts`: a manifest listing `pi/` and
  `claude-code/.claude/skills/` with `!**/node_modules/` collects exactly
  those files (dot-dir included because listed), skips a symlink into
  `skipped`, records the `+x` bit, refuses over 4,096 files with the count,
  and yields the same digest for the same bytes regardless of walk order;
  the lstat fingerprint is unchanged across polls when nothing moved and
  the content digest is recomputed once after a change (count calls on the
  injected hasher).
- `station-hosting.test.ts`: a `from` outside `carryRoots` wears
  `carry-refused` and the station still activates; a changed declaration
  wears `carry-declared` for exactly one pass; two stations with one slot
  are refused; the declaration carries the digest.
- Shell settings test (`settings.rs`): `carryRoots` round-trips.

## Done when

- `bun run test stations core` and `cargo test` green; `check-deps`.
- With `carryRoots` set on a dev daemon and a `.tend-carry` on the example
  setup, the station's declaration carries a digest and the frames read as
  specified; nothing is transferred yet (IH-07b).

## Ref

Spec §2.8 (declaration, fence, collection, fingerprinting), §5 items 2, 5, 6.

## Comments

- 2026-10-09 (land): Done. Landed on main: `defineStation` takes `carries: [{ from, slot }]` on an ssh machine (a `local` machine, a bad slot or a slot named twice is refused). The carried set is what the tree's `.tend-carry` lists, gitignore-style as an allow-list with `!` excludes and `run:` lines kept for IH-07b; symlinks (and a symlinked `.tend-carry`) are skipped and surfaced, `+x` is recorded, and a tree past 4,096 files or 64 MiB is refused with its count. The discovery worker fingerprints by `lstat` and rehashes only moved files. Hosting resolves each `from` under the daemon's `carryRoots` (shell `settings.json`, passed as `--carry-root`) or wears `carry-refused` while the station still syncs; one slot on two stations is refused for both; `carry-skipped` names skipped symlinks; a changed declaration wears `carry-declared` for one pass; an unreadable carried file refuses that carry instead of failing the hosting pass. Admitted trees and digests ride `syncStation`'s `carries` for IH-07b; nothing is transferred yet. Tests: `station-discovery`, `station-hosting`, `packages/tend` index, `tauri-client`, state-document, source-generation/journal, acceptance remote-source-publication, `settings.rs` (`carryRoots` round-trip); `check-types`, `check-deps`. Left for Brian: the dev-daemon line of "Done when" (`carryRoots` set and a `.tend-carry` on the example setup showing the digest and frames) waits for IH-07d's setup declaration and the next alpha install.

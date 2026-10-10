# IH-07d — Brian's setup declares its carry (S8)

ID: IH-07d
Status: done
Type: task
Created: 2026-10-08
Priority: medium — ends the `ssh … git pull`
Blocked by: IH-07c
Spec: [install-handover](../spec.md) §2.8, §5 items 5, 6

## Why

The mechanism (IH-07a–c) carries nothing until a station declares it. The
declaration is setup, not core: the carrying station reads `from`/`slot`
from its own `settings.json` (Brian's decision 5), the `.tend-carry`
manifest lives at `from`, and the machine's `~/.pi` / `~/.claude` links are
set by the manifest's `run:` step (decision 6) — so no path or name of
Brian's enters `apps/daemon`. The example stations in
`examples/stations/brian/` are the tree the setup mirrors from (memory
`tend-mirror-alpha60-three-way`), so the change lands there and Brian
mirrors it.

## What

- One station in `examples/stations/brian/stations/` (Pantry, hosted on
  the devbox) declares `carries: [{ from: settings.setupRoot, slot:
  "setup" }]` from a `setupRoot` setting; its `settings` schema names
  `setupRoot` and `carryRequestsTo` (the station that receives
  `carry-conflict` requests — Workers).
- `examples/stations/brian/.tend-carry` (mirrored to the setup root) lists:
  `pi/`, `claude-code/.claude/CLAUDE.md`, `claude-code/.claude/skills/`,
  `claude-code/.claude/agents/`, `tend/`, `scripts/`, `tools/`,
  `!**/node_modules/`, `!**/.cache/`; and `run:` lines:
  `ln -sfn "$TEND_CARRY_SLOT/pi/agent" "$HOME/.pi/agent"` (and the
  equivalent for `.claude`), `bun install --frozen-lockfile` in
  `pi/agent/extensions` and `pi/tools` when their lockfiles changed. The
  exact list is measured against the bounds before committing (IH-07a's
  collector prints the count and bytes).
- The Workers verbs (`examples/stations/brian/lib/replacement-verbs.ts`,
  `worker-capabilities.ts`) accept the `carried: { slot, path }` argument
  and the Workers skill text tells a Worker how to answer a `carry-conflict`
  request: merge in the slot, propose the listed subtree, name the files.
- `README.md` of the examples documents the carry in one paragraph.

## How

- Station code: `defineStation({ …, settings: { setupRoot: path,
  carryRequestsTo: stationId }, carries: [{ from: settings.setupRoot, slot:
  "setup" }] })` through the settings seam the station already uses
  (`packages/tend/src/station-config.ts:26`); the request target is read
  where the station answers `ctx.requests`.
- The manifest and `run:` lines as above; `TEND_CARRY_SLOT` is the absolute
  slot path IH-07b passes.
- Tests in `examples/stations/brian/*.test.ts` through the station's own
  `tend/testing` kit; `source-collection.test.ts` extends to the carry
  filter.

## Tests

- `examples/stations/brian/views-build.test.ts` / `controllers-build.test.ts`
  stay green; a new `carry-declaration.test.ts` asserts the declaration
  resolves from settings, refuses an absent `setupRoot` with a settings
  refusal (not a crash), and the manifest's listed set is within bounds on
  the example tree (count and bytes asserted against 4,096 / 64 MiB).
- `workers` tests: a `carry-conflict` request produces a `stations.load`
  call with `carried` naming the right subtree (through the fake `tend`
  handle in `tend/testing`).

## Done when

- `bun run test examples` green; `bun run check-deps`.
- Brian mirrors the change into ai-sharing and sets `carryRoots` to the
  setup root on his daemon; after the next install the devbox's `~/.pi`
  points at the slot and a Mac-side edit to a skill appears there within a
  poll — no `ssh`, no `git pull`. A devbox-side edit to `lessons.md` raises
  `carry-conflict`, a Worker proposes it, one *Allow replace* lands it on
  the Mac.

## Ref

Spec §2.8, §5 items 5, 6.

## Comments

- 2026-10-09 (IH-07c review): the *Allow replace* card for a carried replace is meant to name `from`, `path`, file count and delta before Brian presses, but today the Worker learns the resolved `from` only after the press, from the receipt or History. The `carry-conflict` request input is `{ slot, files }`, and `stations.source` does not read a station's carries. Do not paper over this in `examples/` by reading the carrier's `setupRoot` setting from Workers. Raise a core change that gives `from` to the Worker before the press, for example by naming `from` in the `carry-conflict` request input (`remote-stations.ts` `askAboutConflicts`, `request-rules.ts` `CarryConflictInput`) or through a carried-declaration read.
- 2026-10-09 (IH-07d fix round): core runs each `run:` line with stderr discarded and stops at the first that fails, so `link-carried-setup.sh` no longer refuses a real entry: it moves it to `~/.local/state/tend/pre-carry/<path from ~>` (numbered on a name clash) and links, so a devbox bootstrapped with real `~/.claude/agents/*.md` and a real `~/.pi/lessons.md` still reaches `install-carried-dependencies.sh`. Before QA of the Done-when lessons check: the Mac's `~/.pi/lessons.md` is a real file, separate from the setup's `pi/lessons.md`, so a devbox lesson landed through *Allow replace* lands in the setup's `pi/lessons.md`, not in what the Mac's Pi reads — read the check as "lands in the setup". The core change above (naming `from` and the delta in the *Allow replace* card) is still open and not built here; it needs its own ticket. The Done-when lines that need the installed daily driver are left for Brian.
- 2026-10-09 (IH-07d landed): Pantry declares `carries: [{ from: settings.setupRoot, slot: "setup" }]` with `setupRoot`/`carryRequestsTo` settings; `examples/stations/brian/.tend-carry` lists the setup subtrees and runs `scripts/link-carried-setup.sh` and `scripts/install-carried-dependencies.sh`; Workers answer a `carry-conflict` request by loading the listed subtree with `carried: { slot, path }` (`workers/replacement/carried-replacement.ts`), and the Workers skill text and both READMEs say how. Tests: `carry-declaration.test.ts` (settings resolution, absent `setupRoot` refused as a settings refusal, manifest within 4,096 files / 64 MiB on the example tree), `carried-replacement.test.ts`, pantry `station.test.ts`, `source-collection.test.ts`; `bun run test examples`, `check-types`, `check-deps` green. Left for Brian: mirror `examples/stations/brian` into ai-sharing, set `carryRoots` on his daemon, and after the next install run the Done-when QA on the devbox (`~/.pi` on the slot, a Mac skill edit arriving within a poll, the `lessons.md` carry-back through *Allow replace* landing in the setup). The core change naming `from` and the delta in the *Allow replace* card still needs its own ticket.

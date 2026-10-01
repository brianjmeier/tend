# Station replaces context, in the code and on disk

Date: 2026-09-30

## Decision

The Tend unit is a **station** everywhere Tend speaks: the SDK, the agent
tools, the wire, the daemon and renderer modules, the state document, the
state directory, settings, the CLI, the shipped examples and the docs
(ST-02, ST-25, ST-28 to ST-31, ST-33). `context` keeps only its other
meanings: a model's context window and its usage chip, React context, the
DOM context menu, W3C trace context, the unified-diff context line,
Playwright's browser context, GitHub's status context, Rust's
`std::task::Context`, and Pi's own `--no-context-files` flag.

Old data is migrated once, where it is opened:

- **State document**: schema 8 → 9, one rung. It renames `contexts`,
  every `contextId`, `card.context`, ref targets, message, request and
  answer authors, board selectors and comment hands, the
  `context-unavailable` condition, and the procedure names inside stored
  answers' keys. Draws, card slots, request inputs and results are the
  authors' own and keep every byte. A file carrying both spellings is
  refused by the strict decoder, never resolved by a silent winner. An
  older build refuses a schema 9 file by name.
- **State directory**: `station-layout-migration.ts` runs once, under the
  daemon lock, before any store opens. It renames `context-pins`,
  `context-changes`, `context-builds`, `context-loads` and each pin's
  `context.mjs` in place (same inode), rewrites the two ownership ledgers
  under their station names, moves a remote daemon's hosted sources from
  `contexts/` to `hosted-stations/`, and rewrites the change logs and the
  hosted source manifests in place, so those stores read only the station
  spelling. `hosted-stations/` needed a new name: `stations/` already holds
  the composed native trees. A step that finds two different records under
  the old and the new name refuses by name and moves nothing; an
  interrupted pass resumes, and a finished one leaves a marker so later
  boots skip it. It has no inverse: an older alpha booted on this
  directory finds no pins, no change logs and no owned stations under the
  names it reads, even beside a restored schema 8 document. Going back is
  restoring the whole state directory from the backup taken before the
  install (ST-32), on host and remote alike; a remote's own copy matters
  because an older Mac hands it `--contexts-directory <state>/contexts`, which
  it accepts as the alias and finds empty.
- **Remote launch**: a remote daemon's argv lives in its systemd user unit,
  and every deploy proves the installed unit byte for byte. The units that
  ever shipped form a ladder (`UNIT_LADDER` in
  `machines/remote-user-service.ts`): `before-oom-containment-v1`,
  `before-station-rename-v1` (`--contexts-directory <state>/contexts`) and
  `current` (`--stations-directory <state>/hosted-stations`). A deploy hashes
  the installed unit once, recognises its rung or refuses it by digest, and
  proves the standing daemon by that rung's argv. A unit that still names
  `<state>/contexts` boots a new build at `hosted-stations/`
  (`stationsRootAfterRename`). A deploy that restarts a devbox under an
  older rung moves it to `current` between the stop and the start: the
  start intent (`v2`) records the unit digests it moves from and to before
  the unit is published, so a deploy cut off in between finishes the move.
  A deploy that needs no restart never rewrites the unit. When the build it
  would roll back to is below `current`'s floor, the deploy keeps the older
  unit and says why, since a rollback never republishes an older unit.
  Floors compare in the order Tend shipped (`compareTendBuilds`): the
  `0.1.x` development line is older than every alpha.
  `bun run upgrade:remote-unit` walks a devbox
  up the ladder, restarting the daemon when the argv changes and proving a
  new process of the same build; `--to <rung>` walks it back. Each rung
  records the oldest build that accepts its argv (`current`:
  0.0.1-alpha.59), and the tool refuses to put a unit in front of a build
  older than that.
- **Readers that stay tolerant** are the ones the daemon cannot migrate:
  the initial-sources receipt (the shell's), the renderer's stored board
  preferences and pending New-station attempts (the browser's), and
  Brian's Workers roster and replacements (userland). Each reads the old
  spelling and writes the new one.
- **Settings**: `stationsDirectory`, with `contextsDirectory` read as an
  alias. A file with both is refused. The default root is
  `~/.config/tend/stations`, unless only a `contexts` root exists. An
  existing root is never moved or rewritten by Tend: a person's source is
  theirs (ST-29), and moving Brian's installed root is ST-32's operation.

Two formats keep the pre-rename spelling on purpose:

- **Source publication grants, custody and load journals** hash their
  JSON. Grant ids, provision digests and input digests are hashes of that
  text, and grants are shared with a remote daemon. They hash with
  `preRenameDigest` and store with `encodePreRename`/`decodePreRename`
  (`state/pre-rename-spelling.ts`), which keep key order, so the bytes are
  the ones a pre-rename build wrote. Bodies sent between daemons are in the
  station spelling: both ends run one build. Changing the spelling would mean
  reissuing every grant and invalidating every journal. That is a format
  bump for another day, not a rename.
- **The transfer digest's domain string** stays
  `tend-context-transfer-v1`: every stored source digest was taken under
  it.

Authored code keeps working for one alpha through deprecated aliases:
`defineContext`, `ContextConfig`, `ContextProps`, `tend.contexts`, the
`contexts.load`, `contexts.source` and `contexts.history` tool names (kept
from the SDK rename of 2026-09-21), `access: "context"`, a `tend.context.ts` entry,
the kit's `useContextView`, the settings key, the daemon's
`--contexts-directory` flag and the CLI's `--context` option. ST-34 removes
them once the installed setup has moved (ST-32); the flag stays until no
devbox holds a unit below `current`.

## Consequences

- Data shapes the SDK hands to authors changed with the rename and have no
  alias. Examples are a request's `from: { kind: "station", stationId }`,
  a ref's `target.station` and a card's `station` slot. Written stations
  must adopt them when they are mirrored, and `examples/stations/brian` is
  that mirror.
- `contexts.start`, `contexts.programs` and `contexts.configure` are
  renamed with no alias (`stations.start`, `stations.programs`,
  `stations.configureDefaults`). Only the person's client calls them, and
  it ships in the same build as its daemon; a client from before the rename
  already fails earlier, on the snapshot's `stations` key.
- The installed setup's stations read a request's sender as
  `{ kind: "context", contextId }` (Brian's `lib/babysit.ts` `openedBy`).
  Against this build those checks never match and nothing reports it: the
  babysit queue stalls. `examples/stations/brian` already reads the new
  shape, so the mirror lands before or with the install (ST-32).
- The host and a remote daemon speak the same build, and the provisioner
  replaces an older remote before it serves. A remote still running a
  pre-rename build is replaced rather than spoken to across the rename.
- `backlog/stations/rename-audit-2026-09-27.md` stays as history of the
  plan this ADR executes.

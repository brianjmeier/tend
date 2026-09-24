# Importing an existing pi session into a Tend conversation

A Tend conversation *is* a pi session: the daemon launches `pi --mode rpc
--session <file>` against `session.jsonl` inside a state directory it owns
for the conversation, and everything the app shows — the live transcript,
the resting transcript, forks, revive — reads that one file. pi's `--session <path>` is open-or-create, and the file it keeps under
`~/.pi/agent/sessions/**/*.jsonl` is byte-for-byte the same format. So a
session that began in a terminal can become a Tend conversation with no
code change: spawn an empty conversation, rest it, copy the session file
over the one the daemon chose, and revive it.

This is the process today. The follow-up at the end names the one-field
change that would make it a single `tend spawn --import` command.

## Before you start

- **Find the source session.** pi keeps them at
  `~/.pi/agent/sessions/<cwd-slug>/<timestamp>_<uuid>.jsonl`; the slug is the
  working directory with `/` replaced by `-`. The first line is the header:
  `{"type":"session","version":3,"id":…,"cwd":…}`.
- **Close the terminal pi that owns it.** Two pi processes appending to one
  session file interleave entries — see *Two writers* below. Quit the
  terminal session (or let it idle and never touch it again) before copying.
- **Know where the daemon's store is.** The conversation's state directory
  is `<state>/conversations/<session id>/`, where `<state>` is the daemon's
  state directory:
  - macOS (the app): `~/Library/Application Support/dev.michiadas.tend/`,
    so `~/Library/Application Support/dev.michiadas.tend/conversations/`.
  - a provisioned remote daemon: the `--state-directory` it was started
    with (`~/.local/share/dev.michiadas.tend/state` for a persistent
    devbox), plus `conversations/`.
  - anything else (an acceptance world, a checkout run): the directory
    that holds `tend.sock`, plus `conversations/`.
- **Have `tend` on PATH** (`docs/cli.md`, "Where `tend` is").

## The steps

1. **Spawn a promptless conversation** into the context that should own it,
   with the source session's working directory as its cwd:

   ```
   tend spawn workers "Ticket ABC-123 (imported)" --cwd /path/to/that/repo
   ```

   The answer carries the new session id (`sess-…`). Do **not** pass
   `--prompt`: a prompt would write a first turn into the file you are
   about to replace. `--model` / `--thinking` are fine and are re-worn on
   every revive (below).

2. **Archive it — never kill it.**

   ```
   tend call sessions.archive id=sess-XXXXXXXXXXXXX
   ```

   `archive` stops the child and *keeps the record*, launch and state
   directory included, which is exactly what `restore` + `revive` need.
   `kill` removes the record from the board, so there is nothing left to
   restore; `sessions.delete` on an archived conversation removes its
   state directory.

3. **Copy the source file over the conversation's file.** Copy, never move
   or symlink, and keep it private:

   ```
   STATE="$HOME/Library/Application Support/dev.michiadas.tend"
   cp ~/.pi/agent/sessions/<slug>/<timestamp>_<uuid>.jsonl \
      "$STATE/conversations/sess-XXXXXXXXXXXXX/session.jsonl"
   chmod 600 "$STATE/conversations/sess-XXXXXXXXXXXXX/session.jsonl"
   ```

   (A conversation spawned by a daemon older than SDK-03 keeps its file at
   `$STATE/conversations/sess-XXXXXXXXXXXXX.jsonl` until its first revive
   moves it into the directory; copy over whichever the record names.)

   Why copy: the daemon only deletes transcripts that live inside its own
   store (`deleteArchived` refuses a home outside it), the file must be a
   real file directly inside the state directory for the resting read, and
   a symlink would make the Tend child append into `~/.pi/agent/sessions`
   — the two-writers problem by construction. The original stays where it was; you can still open it in
   a terminal later, but do not do both at once.

4. **Restore and revive.**

   ```
   tend call sessions.restore id=sess-XXXXXXXXXXXXX
   tend call sessions.revive  id=sess-XXXXXXXXXXXXX
   ```

   Between the two, the conversation is on the board and resting; opening
   it shows the imported transcript read straight from the file, shaped by
   pi's transport. `revive` runs the recorded launch — same executable,
   same `--session` path, same guidance skills — so pi opens the imported
   file and continues its entry tree.

5. **Check it.** Open the conversation (or `tend call sessions.transcript
   id=…`): the imported turns are the transcript. Send one prompt; the new
   user entry in the file carries `parentId` equal to the imported file's
   last entry id (pi may first append a `model_change` chained off that
   same leaf — see below).

## What to expect after the import

- **Model and thinking level are re-worn on revive.** A conversation
  spawned with `--model` / `--thinking` re-applies them at every revive
  (`wearConfigured`), and one spawned without them boots pi on its profile
  default. Either way, when that differs from the model recorded in the
  imported file, pi appends a `model_change` entry off the imported leaf
  before anything else — the imported turns are untouched, the next turn
  simply runs on Tend's configured model, not the terminal's. Pass
  `--model provider/id` at spawn if the terminal's model should carry over.
- **Guidance skills are injected on revive.** The context's agent program
  (`pi(...)` in `packages/tend/src/agents.ts`) records `--skill` paths for
  the board skill and the pairing/guidance skill; revive verifies those
  files and passes them again. The imported conversation therefore gets the
  same Tend guidance as a fresh one, which the terminal session never had.
- **The resting read is bounded**: the active path of a file up to 64 MiB,
  paged by the transcript reader. A larger import still revives whole (pi
  reads the file itself); only the at-rest read is capped.
- **The header's `cwd` is informational.** The conversation's cwd is the
  one recorded at spawn (`--cwd`); pi opens a `--session <path>` regardless
  of the header. Spawn with the same cwd so relative paths in the old
  transcript still mean what they meant.

## Two writers

A pi session file is append-only and single-writer. If a terminal pi still
has the source open while Tend's child runs on the copy, nothing breaks —
they are different files — but the two histories diverge silently. If you
symlinked instead of copying, or pointed both at one file, entries from two
processes interleave and both sides' `parentId` chains become wrong. Close
the terminal session first; after the import, treat the Tend conversation
as the one that continues.

## Why this works (D5 and the launch record)

Decision D5 in `docs/chat-surface-decisions.md` fixed the daemon's contract
with pi's session file: it is read with local types (header line skipped,
`id`/`parentId` active path walked from the leaf, tolerant of lines it does
not know) and never through pi's session library. Since SDK-03 the daemon
does the bytes — `readRestingTranscript` in
`apps/daemon/src/conversations/conversation-host.ts` stats, streams and
parses the file its transport names — and pi's transport
(`packages/tend/src/pi-transport.ts`) does the meaning, the walk included.
That is what makes "the file is the conversation" literally true on
Tend's side.

On pi's side, `--session <path>` resolves an existing path to "open this
file" (open-or-create), so a file copied in from elsewhere is resumed like
any other. And revive replays the launch that spawn recorded — executable,
`--mode rpc --session <that path>`, skills — so the daemon-chosen path is
the only path pi ever sees. Put together: any v3 session file placed at
`<state>/conversations/<sess-id>.jsonl` while the conversation rests becomes
that conversation's history at the next revive.

Verified end to end against an isolated acceptance daemon in
`tests/acceptance/conversation.gate.ts` ("an existing pi session imports by
copying its JSONL over an archived conversation's file"): promptless spawn,
archive, a synthetic v3 file (header, `model_change`, two messages) copied
over `run.sessionFile`, restore (resting transcript shows the imported
turns), revive (live transcript shows them), and a follow-up prompt whose
user entry has `parentId` = the imported leaf. The child there is the
suite's `fake-pi`; the same open-and-continue was checked by hand with pi
0.84.2 (`pi --mode rpc --session <copied file>`: `get_messages` returned the
imported turns, `get_entries` reported the imported leaf, and pi appended a
`model_change` with `parentId` = that leaf).

## Dead ends, so nobody retries them

- `pi({ args: ["--fork", …] })` — pi exits 1: `--fork` conflicts with
  `--session`.
- Overriding `--session` through the program's extra args — the record's
  `run.sessionFile` no longer names the real file, so the resting
  transcript, fork bookkeeping and `deleteArchived` all look at the wrong
  path.
- `kill` then re-spawn under the old id — the id is minted by the daemon
  at spawn; there is no way to ask for one.

## Follow-up: make it one command

The smallest first-class version is a copy performed by the daemon before
the child ever starts, which removes steps 2–4 and the two-writers window:

- `packages/tend/src/index.ts`, `ConversationSpawnDetails` (~line 1232):
  add `importFrom?: string` — an absolute path to a pi session JSONL.
- `apps/daemon/src/conversations/conversation-host.ts`, `spawnInto`
  (~line 929, right after `sessionFile` is chosen and before
  `input.program.command(...)`): when `importFrom` is set, stat it, refuse
  anything that is not a regular file whose first line is a
  `{"type":"session"}` header, and copy it to `sessionFile` with mode
  0600. The launch, record and revive paths need no change — they already
  treat the file as the conversation.
- `apps/cli/src/cli.ts`, the `spawn` case (~lines 444–478): add
  `--import <path>` and pass it as `conversation.importFrom`; the wire
  schema for `sessions.spawn` gains the same optional string.
- Tests: the acceptance case above becomes the spec — the same assertions
  with `importFrom` replacing the archive/copy/restore steps — plus a
  refusal for a missing or non-session file.

# UPK-117 — An agent hands the person a file: it downloads to the Mac by itself, with progress, listed per session

ID: UPK-117
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

R-173 (report 93). keen-zebra built an xlsx on the devbox for Brian to upload to Google Sheets from his Mac. The only way to hand it over was asking him to run scp. Files moved only one way: from the person's client to a machine (`machines.upload.*`, claim, discard). Nothing carried a file from a machine to the person.

## What

- **`files.give {path, label?}`**: a new session verb in the catalogue, open to every session without a grant, on every program. It answers `{id, name, bytes}`.
  - `apps/daemon/src/sessions/given-files.ts` runs on the session's machine. It refuses, naming the fix:
    - a relative path;
    - a missing file ("check the path");
    - a folder ("zip it first");
    - a file over 1 GB ("split it or compress it");
    - an unreadable file ("chmod u+r").
  - It copies the file into `<state>/given/` at once and keeps a manifest with a revision, which survives a restart.
  - `files.given {after, waitMs}` is a long-poll that answers when the revision moves. `files.read {id, offset, length}` reads 1 MiB chunks as base64. Both are user-only reads.
  - When the state document drops a session (archive or delete), its staged copies go.
- **`apps/daemon/src/machines/downloads.ts`** runs only on the daemon of the computer running the Tend app.
  - It watches every machine's given files: the local store directly, and each remote over its existing machine channel (`clientForMachine(...).rpc`, bulk lane for chunks). Each watch and each transfer is forked on the services scope through `foreignPromise`, so shutdown cancels and joins it.
  - A transfer writes `.<name>.<id>.tend-part` in `~/Downloads/Tend/<callsign>/`, then places it under the first free name (`name`, `name (2)`, …) with link-then-unlink, so the final name is never half-written and is never overwritten.
  - Before a file takes its final name, it is marked `com.apple.quarantine` (`0081;<time>;Tend;<machine> <callsign>`) through `/usr/bin/xattr`, as a browser marks a download, so macOS asks before running anything an agent gave. A file that cannot be marked fails rather than showing unmarked.
  - A failure retries after 1 s, 4 s and 15 s, then shows `failed` with its cause and a Retry press.
  - Records `{name, label, bytes, doneBytes, state, cause, path, at, callsign, session, machine}` persist in `<state>/downloads.json`. A record still downloading when Tend stopped comes back as failed, so Retry is offered.
  - When the machine's listing drops a give (its session was archived), its record goes. The file in Downloads stays.
  - `downloads.list` (user or phone), `downloads.retry` and `downloads.again` (desktop only) are the renderer's procedures.
  - Clock, timers and fs (`DownloadsIo`, `GivenFilesIo`) are injected.
- **Renderer** (`packages/renderer/src/sessions/downloads.tsx`):
  - `useDownloadsFeed` polls `downloads.list` every 0.5 s while something is downloading, and every 4 s otherwise.
  - A `files.give` call in chat renders as a file card: name, label, size, progress bar. A done card offers Open and Download again; a failed card offers Retry.
  - The session menu has "Downloads (n)", which opens a dialog listing that session's files the same way.
  - On the phone, the list and cards have no presses.
  - No Tauri change.
- **Guidance**: Tend's presence for every program now ends with "To give the person a file (a sheet, a screenshot, a video), call files.give with its path; it downloads to their computer by itself. Never ask them to scp."

## Comments

- Commit: see the commit that carries this ticket.
- **Decided while building:**
  - The machine channel has no push from a remote to the Mac, so discovery is a long-poll on the existing rpc (20 s wait, 30 s deadline), one per machine, rewatched every 30 s as machines come and go.
  - Open uses the existing open-outside adapter (`openMachineFileLink`, machine `local`) on the file's folder. That opens the folder in Finder: the closest thing to "reveal" without a Tauri change.
  - Each retry restarts from byte 0; the transfer never resumes partway.
  - Station code calling `tend.files.give` is refused: a file is given by a session.
  - Sizes are held on both sides. The staged copy is re-checked after copying, so a file that grew past 1 GB meanwhile is refused and leaves no staged copy. The Mac refuses a listing that names a file over 1 GB, and stops a transfer whose machine sends more than the declared bytes.
  - A commit-time security review pointed out that a remote agent's file landed unmarked. The quarantine mark answers it without asking Brian per file, which the spec rules out ("downloads by itself").
- **Tests:**
  - `given-files.test.ts` covers the refusals and their words, the staged copy outliving the original, the long-poll, bounded reads, archive release, and restart.
  - `downloads.test.ts` gives a file on a fake devbox through the same procedures, with a 4 KiB chunk. It covers:
    - the file arriving byte for byte under `Downloads/Tend/keen-zebra/`, with progress 0 → 4096 → 8192 → done;
    - a name clash getting " (2)";
    - every file marked before it is placed, and a file that cannot be marked never showing;
    - a machine sending more bytes than declared being stopped, with nothing shown;
    - a cut transfer leaving no partial file, retrying at 1 s, 4 s and 15 s, failing, and then Retry succeeding;
    - Download again;
    - archive dropping the record and the staged copy while the downloaded file stays;
    - a local copy and records surviving a restart.
  - `downloads.test.tsx` covers the card and list states, the phone being read-only, Open and Download again calling their adapters, and the chat card for `mcp__tend__files_give`.
  - `menus.test.ts` covers Downloads (n). `agent-guidance.test.ts` checks the sentence. `index.test.ts` covers the catalogue census.

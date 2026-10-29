# UPK-266 — The report mailbox and Backlog's lane state are never written in place, and a torn mailbox no longer stops every settle

ID: UPK-266
Status: done
Type: bug
Created: 2026-10-29
Project: upkeep

## Why

R-371 (also R-372, R-373 and devbox reports 152-155). From 18:13Z on 2026-10-29, every Backlog settle on dev-brian failed, and so did every `actions.backlog.report`, with "JSON Parse error: Unrecognized token" on a NUL byte. `backlog.reports.json` held 9613 bytes of valid JSON followed by 10790 NUL bytes: `lib/lanes/mailbox.ts` wrote a shorter mailbox over a longer one in place with a plain `writeFile`, and a restart killed the daemon before the file's new length was settled. Every settle reads the mailbox, so one torn file stopped every lane until the keeper cut the NULs off by hand.

## What

- `writeDurableText` (`lib/durable-file.ts`) writes a temporary file, fsyncs it, and renames it over the old one. A temporary file whose write fails is removed. `saveDurableFile` now goes through the same write, so it fsyncs too. The mailbox (Backlog's and PRs') and Backlog's lane state (`stations/backlog/io.ts`) write through it. Other Backlog files were already written through `saveDurableFile` or the private temp-and-rename writers.
- `parseJsonFile` (`lib/json-file.ts`, no Node imports, so the visual bundle can carry lanes) refuses unparseable JSON by naming the file and the byte offset where it stops being JSON. Lane state (`decodeState`, given the state file's path) and the mailbox both read through it.
- A mailbox with valid JSON followed by NUL bytes is read as that JSON and written back without them, with one log line saying it was repaired. A mailbox that does not parse, or that is not a list of reports, is moved aside to `<path>.unreadable-<ISO time>` with a log line. The call that found it is refused, naming the file, and the next call works on an empty mailbox.
- R-366 and R-368 are untouched.

Tests: `lib/lanes/mailbox.test.ts` (NUL-padded mailbox read and repaired; unparseable and wrong-shape mailboxes moved aside under a dated name, naming the byte; a reader holding the old file sees it whole after a shorter write; a write killed between its temporary file and the rename leaves the previous mailbox; on disk, both cases), `lib/durable-file.test.ts`, `lib/json-file.test.ts`, `lib/lanes/memory.test.ts` (lane state names its file and byte), `stations/backlog/tend.station.test.ts` (a station built again settles a report from a NUL-torn mailbox; this failed with "Unrecognized token" before).

Size: reload.

## Comments

- Landed in the commit that adds this ticket.

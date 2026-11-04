# UPK-350 — A leftover self-compactions.json no longer blocks every Worker's compactMe

ID: UPK-350
Status: done
Type: bug
Created: 2026-11-04
Project: upkeep

## Why

Report 200 (R-478): on the devbox every `actions.workers.compactMe` failed with
"self-compactions.json does not read as Workers' compaction requests". The file held
a bare `[]`, most likely left by an uncommitted workaround. The decoder in
`examples/stations/brian/lib/self-compaction.ts` accepted only `{ version: 1, asks }`
and `read()` rethrew, so this one file blocked every ask and every loop pass. Batch
Workers could not register a compaction, so they never rested between commits.

## What

- A file holding a bare empty array now reads as no requests.
- Any other content the decoder refuses (another shape, a non-empty array, invalid
  JSON) is moved once to `self-compactions.json.unreadable-<stamp>` in the same folder.
  One trouble line names the moved file, and Workers carries on with no requests.
  A failure to read the file at all still throws.
- The next write stores `{ version: 1, asks }` as before. `pending()` now reads in
  turn with the other reads, so two reads never race to move the file.
- Tests in `lib/self-compaction.test.ts` cover `[]`, `{"x":1}`, invalid JSON, a
  non-empty array, and a valid file.

## Comments

Landed in the commit carrying `R-478 · UPK-350`.

# UPK-253 — The session archive is a slim index over one cold record per session, and sessions.archived answers by revision

ID: UPK-253
Status: done
Type: bug
Created: 2026-10-29
Project: upkeep

## Why

R-359 (report 213). On dev-brian the archive was one 11.9 MB state part holding 747 whole session records (mail 7.1 MB, subtitles 2.1 MB, runs 1.8 MB). Parts are content-addressed, so every archive change encoded, hashed and wrote all of it again. `sessions.archived` answered the whole archive every time (3.75 MB, 3 s on the Mac), and clients asked 21–48 times a minute: `use-link-history.ts` on each new link id, `installation-client.ts` across every machine, and the home daemon forwarding remote archives.

## What

- Layout `parts-v2` (`state-document-parts.ts`): each archived session is its own content-addressed cold part in `state-parts/`, and the spine's `archived` names an index part (`archive-index.ts`) holding per session only id, callsign, stationId, displayName, a subtitle cut to 80 characters, refs, machine, createdAt, lastActiveAt, board ids, and the hash of its cold record. No mail, run, launch, card or full subtitle. The encoder caches the index by the archive array, so a commit that leaves the archive alone re-encodes nothing, and archiving one session writes its cold record plus the index.
- Garbage collection follows each kept spine's index to its cold records, so the generations, before slot and rolled-back documents keep every part they name.
- Migration: a `parts-v1` spine still opens, and its next commit writes the cold records before the spine that names them. An interrupted run resumes on the next commit, and a second run writes nothing. The `parts-v1` before slot keeps `tend rollback` working, as with earlier migrations.
- `sessions.archived` answers `{ sessions, revision }` from the index, and `{ unchanged: true, revision }` when called with the revision it last gave. The home daemon (`remote-routing.ts`) and the installation client keep each machine's last answer and ask it with that revision. Their own revision joins the machines' revisions and is given only when every machine answered with one. A machine without revisions is asked plainly, as before.
- Client port `sessions.archivedSince(revision)`; `use-link-history.ts` sends its revision and keeps its list on an unchanged answer.
- Lookups by id (`session-mail.ts`, `mail-delivery.ts`, `session-host.ts` restore/delete, `session-boards.ts`, `board-comments.ts`, `station-requests.ts`) use `archivedEntryOf`, a map built once per archive array.

Not as specced:
- Cold records are content-addressed parts, not `state/archive/<id>.json`. That reuses the shelf's sync, GC and before-slot rollback.
- Cold records are joined into memory at open, not read lazily by id. Readers stay synchronous and unchanged. Startup still reads the whole archive once.
- There is no default 200-entry page. Restore/delete owner resolution and link history need every archived id. The revision makes repeated reads cheap, and no caller needed paging.

Measured with `bun tooling/benchmarks/archive-index.ts <archive part>`:

| | before | after |
|---|---|---|
| Mac archive copy (313 sessions): archive part | 2454 KB | 138 KB index |
| Mac: sessions.archived answer | 1328 KB | 115 KB; unchanged ≈ 50 B |
| Mac: archive one more session | 4–6 ms | 0.3–0.5 ms |
| dev-brian shape, synthesized (747 sessions): archive part | 11195 KB | 264 KB index |
| dev-brian shape: sessions.archived answer | 2120 KB | 209 KB |
| dev-brian shape: archive one more session | 11–67 ms | 1.2–3.3 ms |

The Mac's real entries carry longer names, so at 747 sessions that shape scales to about 330 KB of index, just over the 300 KB target. Disk writes are not in these times. The dev-brian part itself was not measured.

Tests: `state/state-document-archive.test.ts` (100 KB of mail goes to the cold record and not the index; lookup map and revision; v1→v2 migration, rerun and rollback slot; interrupted migration), `sessions/session-host.test.ts` (revision and unchanged), `machines/remote-routing.test.ts` (per-machine revisions; no revision without one), `client/installation-client.test.ts`, `boards/BoardCanvas.links.test.tsx` (no re-listing on an unchanged revision).

Size: install.

## Comments

- Landed in the commit that adds this ticket.

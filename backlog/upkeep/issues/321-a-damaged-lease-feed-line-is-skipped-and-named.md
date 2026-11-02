# UPK-321 — A damaged line in a PR lease feed is skipped and named, so reading leases never fails on it

ID: UPK-321
Status: done
Type: bug
Created: 2026-11-02
Project: upkeep

## Why

R-444 (report 260). On the devbox, `actions.prs.leases` threw "SyntaxError: JSON Parse error: Unrecognized token '\u0000'" 10 times between 03:09Z and 06:06Z on 2026-11-02, right after the VM's unclean resets. `feedOf` in `examples/stations/brian/stations/prs/lease-io.ts` ran `JSON.parse` on every line of the per-project lease feed (JSONL appended with `appendFile`), so a line of NUL bytes or a half-written last line from a cut-off append failed the read whole. `leases.ts` reads the feed for every project shown, so one damaged feed broke every `leases()` call and the leads that check who may push.

## What

- `lib/json-lines.ts` reads JSONL tolerantly: each line is parsed on its own after stripping NUL bytes, and a line that is empty, does not parse or does not decode is skipped and counted.
- The lease feed reads through it with a `FeedEntry` decoder; the station logs "<path>: skipped N damaged feed lines (likely a cut-off write)" once per file and count through a new required `warn` seam.
- The next append repairs a feed that ends without a newline, holds NUL bytes or has damaged lines: the original is kept beside it as `<path>.damaged-<ts>`, the feed is rewritten atomically (temp file plus rename, mode 0600) with its valid lines, then the append runs. Feed appends are serialized so a repair cannot drop a concurrent append.
- The push log (one JSON list) reads as no pushes when it does not parse after stripping NUL bytes, and logs the skip the same way; the Safety station's next push record rewrites it whole.
- The ledger (`lib/ledger.ts`) and the Workers roster archive (`archivedGoalOf` in `lib/worker-roster.ts`) skip damaged lines the same way. They have no log seam, so they skip silently. No mail log in the PRs or Workers stations is append-only JSONL.
- `leases()` still answers its leases; its `writes` omit the skipped lines.
- R-439 had just made the lease book, keeper book, push log and feed refuse a non-JSON file by naming it. The lease book and keeper book keep that refusal; the feed and push log now skip and log instead, since they are append-only history and refusing them still failed every `leases()` call.

## Comments

- Fixed in the commit that carries this ticket (trailer `R-444 · UPK-321`). Size: reload.

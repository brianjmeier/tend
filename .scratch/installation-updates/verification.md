# LD-07a verification — 2026-09-14

Base: 41c5be931eb079b3cf4daf2d8c3848e1e0fec884.
Branch: codex/installation-ld07-relay-page-removal.
Final production/test diff verified before commit; only this evidence and PR
metadata were written afterward.

## Executed by supervisor

- `WRANGLER_LOG_PATH=/tmp/tend-ld07-wrangler.log WRANGLER_SEND_METRICS=false bun test apps/relay`:
  **109 pass, 5 skip, 0 fail**, 1,629 assertions, 114 cases across 12 files,
  11.67 seconds. Loopback permission granted through ordinary approval tooling.
- `bun run check-types:core`: pass.
- `bun run check-deps`: pass, 592 source modules; includes check-runtime passing
  across 151 daemon modules.
- `git diff --check`: pass.
- Separate Worker reconstruction migration: 23 pass, 0 fail; included again
  in the final full run. All original durable fence reconstruction cases retained.

Five skips are configuration-specific: the two Worker shared suites do not
pre-enroll machine routes; the fenced Bun/Worker cases skip unfenced reclaim,
and the default Worker skips durable departure fencing. Opposite mode scenarios
execute in their applicable suites. The dedicated actual Worker machine-enrollment
runtime test executes and verifies sealed machine-pipe traffic.

Real local Bun and workerd cover no plaintext request forwarding, browser
guidance, bidirectional home pipes, machine enrollment/pipes, home departure,
fenced/default reconnect policy, heartbeat, authentication, and pairing lookup.
Original durable/SQLite/rotation/auth tests remain; removed tests exercised only
the deleted plaintext HTTP carrier's deadlines, streams, headers and uploads.
Review caught and corrected overly broad draft test deletion before this run.

## Limits and remaining work

No deployed Cloudflare host or physical device QA, release build/install/update,
installed configuration change or external credential operation. No complete
repository test-suite claim. LD-07b still owns daemon carrier cleanup and
README/mobile/architecture documentation after shared-path reservation. LD-07
remains open pending that scope and independent review. Relay runtime source
contains no carry/pending HTTP response path, x-tend-base, same-origin proof,
offline reconnect document or Worker hang-up proxy.

## Dependencies

One added direct dev/test dependency: wrangler 4.131.1. Exact inventory,
alternatives, license/platform requirements and footprint are recorded in
dependency-decision.md and dependencies.json. No app runtime dependency added.

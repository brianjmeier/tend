# REL-02 local linear replay onto `fc045bca`

This addendum records local gates on source head
`39758f99fadd6dc9f54c9efb814f9dc4d2104463` (exact parent main
`fc045bcaee51f3a8a9c536fdf8e4bc593543db42`). The branch replays all
96 commits of PR #309, then three local review fixes: retain the BD-42
`createEvent` test helper, keep plain `bun test` in the rebuild plan beside
the sharded CI workflow, and route new request tests through the REL-02
test-daemon factory while naming the credential-redaction helper as an
intentional real-child proof. The pushed PR and earlier evidence remain
unchanged. No new visual capture is claimed at this head.

The final board-stack replay was conflict-free. Range-diff against the
reviewed `b97ff4ad` copy maps 98 commits, 96 equal; its two context shifts
are test imports, not production code. Focused source-matched results:

| Selection | Result |
| --- | --- |
| Board/kit/shell after BD-09 | 583 pass, 0 fail |
| Catalogue, requests, draft privacy, touch shell and kit | 182 pass, 0 fail |
| CLI, hosting, daemon server and session host preservation | 9 pass, 0 fail |
| TestClock, process groups, channel client and tip | 84 pass, 0 fail |
| Post-fix ratchet and context requests | 33 pass, 0 fail |
| Real credential-redaction daemon proof | 1 pass, 0 fail |
| `check-types`, `check-deps`, `git diff --check` | pass |

`bun run test:gate` passed **39**, skipped **8** (soak and unavailable
loopback OpenSSH), failed **0** across seven files in 191 seconds. Desktop,
mobile and sidecar builds passed. Offline native Cargo tests with local
socket permission passed **192**, failed **1**, ignored **2**. The lone
failure, `bridge_view_path_mirrors_the_typescript_route_source`, has the
same `CONTEXT_VIEW_ROUTE_PATTERN` panic on exact unmodified main after its
required sidecar/desktop build. A restricted native run additionally had
13 local-listener permission failures; they passed with permission.

Plain `bun test` was attempted with local socket access, then stopped at
18 minutes with **2,521 passing case lines and three failures**, no closing
summary. It was still advancing through context-hosting but could not
reasonably serve as REL-02's fast gate on this host. The failures were a
5-second release-creation timeout and two paired mobile-artifact exit-code
cases. The mobile cases fail identically on exact main. The release test's
source is unchanged; it passes alone on both main (3.85 s) and this branch
(3.37 s). An unrelated full Bun run overlapped this measurement.

The first `bun run test` sharded run was stopped after seven minutes under
another full sharded run's host load, with core/contexts incomplete. Machines
finished 768 pass/0 fail. UI finished 2,195 pass/2 paired mobile-artifact
failures; examples finished 2,018 pass/2 compiler timeouts/2 suite errors.
Core's discovery-owner ratchet found two newer-main fixtures and was fixed
after the run; its exact file and both related fixtures pass, as above.
Because the unrelated full suite was still active after 20 minutes, no
second broad sharded run was started. **A clean under-seven-minute sharded
result is therefore not proved at this head.**

Raw local logs are under `/private/tmp/tend-rel02-fc045-*.log`; the scoped
old-PR-versus-integrated conflict patch and stat are
`/private/tmp/tend-rel02-scoped-conflict.{patch,stat}`. The original PR's
`2026-09-23-rel02-fast-suite` evidence describes its old parent and is not
source-matched to this replay.

# Remote source publication round trip — 2026-09-05

Status: implementation complete within the approved 35-path backend scope;
verification and the immutable handoff are recorded below. CB-02 remains open.

## Implemented boundary

An authored action running on the source daemon calls the existing catalogued
`tend.contexts.load`. Its source names that daemon's canonical machine identity,
an absolute directory and an intended manifest of file paths, byte lengths and
SHA-256 hashes. The manifest is constructed before authoring the files. Capture
reads and checks those exact bytes, including on Linux; it never substitutes a
later scan. Local callers retain their existing input shape; an explicitly
supplied local manifest is also validated and retained across replay.

The configuration daemon issues a private provision through ordinary
`host.activate`, binding its authority to the peer, context and active generation.
The receiving daemon retains provisions in a private authority file. Trusted
context leases authorize admission; claimed JSON identities and agent bearers
cannot access the owner channel. The provision grants a child namespace under
the configured contexts root, so a new destination need not exist at deployment.
It is internal hosting metadata, not an authored permission API or SDK verb.

The source daemon durably holds capture and request metadata while the
configuration daemon is offline. The configuration daemon's runtime-owned relay
uses the existing `DaemonChannelClient` and managed machine owner to list, read
and settle requests. Fixed private RPC names use a separate owner credential,
bounded bodies and bounded responses; gateway access is refused. Body timeout
cannot turn a complete JSON prefix into a completed request, and cancellation
is joined. No reverse SSH, renderer or per-call transport process is introduced.

The relay verifies the issued provision and submits captured bytes to the same
canonical journal used by local loading. The journal remains the sole canonical
admission inventory and restores reservations before discovery. It retains the
authenticated request binding and verifies it again on restart. Remote staging
is request custody, never a second authoritative context-source registry.

Prepared creation and replacement reuse normal hosting, source exchange and
remote ownership. SSH execution returns the actual host's fingerprint,
activation revision and view status, rather than inferring readiness from the
configuration daemon's build. The original host manifest retains its historical
receipt. Local→SSH retires the local activation before activating remotely.
SSH→local confirms remote retirement and retains recovery custody through the
existing suspended ownership ledger until canonical publication can continue.
SSH→SSH and identical-generation replacements retain ordinary ownership and
resource semantics. Proven expectation refusals settle durably; contention,
uncertain writes and pending activation remain retryable.

The source daemon persists settlement before compacting captured payloads.
Lost acknowledgements therefore replay the historical result without a new
capture, duplicate destination or extra activation. Grants remain scoped to
their originating context generation; this proof does not claim a new
cross-generation public recovery capability.

## Verification

All fixtures live in private temporary directories and use owned processes and
Unix sockets. No installed configuration, external service, SSH host, dependency
installation, commit, push or publication was used.

- The first complete create round trip passed 25 assertions. A real remote
  sidecar received ordinary deployment from a separate configuration daemon,
  admitted an authored load while that daemon was stopped, retained the capture
  after the original source was removed, and recovered after both processes
  restarted. The new child action ran on the remote daemon. Its receipt matched
  the actual host manifest. A lost settlement acknowledgement did not reactivate
  the child; changed inputs, forged ownership and changed source bytes refused.
- The extended scenario passed 48 assertions before the final terminal-refusal
  addition: SSH→SSH replacement, identical remote generation reuse,
  SSH→local→SSH handoff, historical receipt replay, and a restart after confirmed
  remote retirement but before canonical source exchange.
- Red/green regressions cover authority scope, immutable manifest input,
  canonical request binding, actual remote receipts, concurrent origin
  admission, uncertain custody writes, lost settlement acknowledgement and
  private request timeout. A relay shutdown test proves signal cancellation and
  joining an entered response before releasing custody.
- The initial adjacent gate passed 353 tests across context loading, prepared
  hosting, remote coordination/hosting and RPC procedures/client/server.
- Final core types and dependency boundaries pass; the latter checked 322
  source modules. Final test totals and the frozen manifest follow below.

## Limits and remaining evidence

Canonical admission: 64 retained requests, 256 MiB decoded source and 384 MiB
admission JSON across all source scopes. Origin custody independently bounds
requests and bytes to the same totals, retaining terminal metadata without
eviction. Authority has a 1 MiB file bound and at most 256 issued and 256 received
provisions. The private owner request body is limited to 16 KiB and five seconds;
capture responses are bounded by the existing 96 MiB request envelope.

The two-process proof uses real transport, hosting, capture, journal and sidecar
composition, with a fixture adapter supplying the already managed Unix channel.
It does not prove actual Linux SSH provisioning or packaged-artifact deployment.
It also does not prove a real worker moving/spawning into the child, configured
Workers-versus-Planner action exposure, or the phone/iPad/desktop authoring flow.
Direct user RPC cannot claim a remote origin; trusted remote actions supply that
authority. These are evidence/scope boundaries, not reasons to close CB-02.

Product vocabulary and architecture impact were checked in `docs/rebuild-plan.md`
and the approved primitive proposal; both now describe the implemented ownership
and receipt path. CB-02 records the evidence while leaving its broader criteria
open. No additional domain vocabulary or SDK operation was introduced.

## Final gates and handoff

- Publication acceptance plus SDK, relay, custody and protocol: **66 passed,
  292 assertions, zero failures** across five files. The final two-process
  scenario also proves a stale expected-source refusal surviving both restarts.
- Adjacent loading, generation, journal, remote coordination, hosted activation,
  procedures, server and client: **424 passed, 2,463 assertions, zero failures**
  across eight files.
- The complete hosted-activation file passed again after the scoped filesystem
  fault boundary: **36 passed, 143 assertions, zero failures**. Its two receipt
  directory-sync scenarios use an injected manifest-directory sync operation;
  no global filesystem interception is used for those scenarios. The default
  and injected implementations open a real directory handle and close it in
  `finally`. The replacement scenario retains its full rollback/retry assertions
  and has a 30-second deadline for three real activation/build stages; its old
  five-second default failed under the combined suite.
- `bun run check-types:core` passed again after that final boundary change.
  `bun run check-deps` passed with 322 modules.

The final scope manifest and patch are under
`/private/tmp/tend-remote-round-trip-final-frozen/`. The manifest records original
and final SHA-256 hashes for all 35 approved paths and identifies the 31 changed
paths. Four approved paths needed no changes. This patch is relative to the
pre-slice snapshot, not the shared working tree's Git base. The separately
extractable filesystem-fault/deadline patches are
`/private/tmp/tend-remote-hosting-fault-boundary-ui.patch` and
`/private/tmp/tend-remote-hosting-fault-boundary-terminal.patch`; each passed
`git apply --check` against its respective frozen candidate without mutating it.

Final logs are `/private/tmp/tend-remote-round-trip-final-acceptance.log`,
`/private/tmp/tend-remote-round-trip-final-adjacent.log`,
`/private/tmp/tend-remote-round-trip-final-hosting-fsync.log`,
`/private/tmp/tend-remote-round-trip-final-fsync-types.log`, and
`/private/tmp/tend-remote-round-trip-final-deps.log`.


## Isolated candidate verification

The independently checked candidate at `/private/tmp/tend-remote-round-trip-candidate`
is assembled on local parent `473880be42336354da97522ffd2ce01240bbf458`.
Its full Bun suite passed with **3,403 tests, 68 skips, zero failures and
16,816 assertions** across 273 files. Enabled acceptance passed with **44 tests,
400 assertions and zero failures**. All three type checks, dependency boundaries,
desktop and mobile builds, and the packaged sidecar build passed. Logs use the
`/private/tmp/tend-remote-round-trip-candidate-` prefix (`full.log`,
`acceptance.log`, `types.log`, `deps.log`, and `builds.log`).

The real Linux/DevBox SSH acceptance remains unrun. These local results do not
close that requirement or the broader CB-02 ticket. Integration remains pending
the parent PR's requested rebase approval.

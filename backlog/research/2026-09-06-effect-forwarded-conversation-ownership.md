# Forwarded conversation stream ownership

This bounded EFF-04 transport slice gives a forwarded conversation response an
internal daemon scope. It does not complete EFF-05 or migrate other wire owners.

## Decision

The daemon server owns a child scope for conversation proxies and passes it
through its proxy callback to `openConversationStream(sessionId, scope)`. Each
open registers its own child before calling foreign fetch. That child owns the
header acquisition, abort signal, actual response reader, cancellation, pending
read, and reader lock. The context SDK and client factory remain unchanged.

Consumer cancellation, server stop, root shutdown, EOF, and a source fault all
close the same child. Cancellation joins the underlying reader cancellation and
pending read before releasing the lock. Successful retirement detaches the child
before EOF becomes observable. Failed cancellation remains registered and rejects
its explicit close and parent/root drain. A response refusal stays the primary
channel error if cleanup also fails; the owner retains the cleanup failure.

Header acquisition retains the existing five-second abort budget. Accepted bodies
are long-lived. Shutdown aborts the actual fetch signal immediately and retains
custody if foreign fetch ignores abort: a late response is cancelled and joined
before the open refuses or shutdown completes. An indefinitely uncooperative
foreign operation still relies on the existing outer shutdown grace; the inner
owner does not manufacture successful retirement.

Bytes remain opaque. A source read failure retains the existing EOF wire behavior
and diagnoses the transport generation captured at open. Shutdown-induced source
abort does not report a transport failure. An already-errored reader's shared
cancel rejection is the source error, while an independent cancellation failure
remains a cleanup failure.

Server stop starts proxy closure alongside its existing independent stream,
admitted acquisition, PTY, server, and RPC drains. It never closes the borrowed
parent scope. The preceding PTY ownership and sibling-drain behavior are preserved.

## Boundaries and baseline

The seven owned paths are the channel client and test, daemon server and test,
sidecar, conversation proxy integration test, and this report. All six existing
files were captured before editing under
`/private/tmp/tend-eff04-forwarded7-before-20260906`. Its manifest SHA-256 is
`a49ea78828898607ff42a10775aed6207261e9c3f451941d59401be9153749eb`.
The four overlapping PTY files matched that slice's final snapshot exactly before
work began: server, server test, sidecar, and conversation proxy test.

No domain vocabulary, authored workflow meaning, public SDK contract, persistence
model, or authorization boundary changes. `docs/rebuild-plan.md` remains the
product contract. Remaining board snapshot/read loops, unary channel calls,
general server stream wrappers, and other transport lifecycle owners remain
separate inventory; this report makes no broader completion claim.

## Verification

All commands used `TEND_TEST_NO_INSTALL=1` and Bun 1.3.5. Unix-socket suites ran
with socket permission after the initial sandbox attempt returned EPERM.

- Direct RED: 1 pass, 12 fail, 22 assertions across the two transport test files.
  Failures showed early cancellation/server stop, un-aborted pending headers,
  missing refusal-body cancellation, swallowed cleanup failure, and reader locks.
- Focused GREEN: 13 pass, 0 fail, 64 assertions. Covers held cancellation, idle
  root shutdown, invalid status/content type, opaque EOF, held headers and late
  response, cleanup rejection, generation capture, shared abort, repeated stream
  retirement, and the real five-second header deadline; includes real client to
  server scope propagation for cancellation and pending headers.
- Focused callers: 126 pass, 0 fail, 1,044 assertions across
  `daemon-channel-client.test.ts`, `daemon-server.test.ts`,
  `conversation-proxy.test.ts`, and `daemon-sidecar.test.ts` (38.15 seconds).
- Core TypeScript check passed. Its first run caught the Bun/DOM reader-result
  naming mismatch; using the actual reader return type fixed it.
- Dependency boundary check passed across 322 source modules.

No full suite, build, native process, installation, or external mutation was run
for this slice. One bounded cleanup and subsequent integration verification remain
with the coordinating task.

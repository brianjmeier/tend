# Tend MCP: original disconnect, current exact-command proof

Captured 2026-10-07 in read-only Luna investigation. No provider session was
created or revived, no tool action was invoked, and no configuration or
authentication was changed.

## What is verified

Representative original Night transcripts explicitly reported tend: Connection
closed during provider MCP discovery. THE-4822 (sess-03c791e7-5082) and
THE-5561 (sess-14c24f03-4fe8) retained the failed-server diagnostic; THE-4792
(sess-ccce61ce-f49b) retained it while later using Tend CLI station tools.
THE-4562's final report also describes MCP failure and its CLI fallback.
Separate GitHub/Greptile auth failures and a docs-server timeout were present
in some provider diagnostics; they are not evidence of Tend's specific cause.

On the now-reachable devbox, the four extant Claude processes were matched to
their session credentials entirely inside the inspection process. Each had
the Tend socket and session-token variables, and tend resolved on its actual
PATH to the packaged program-adapters-v1/bin/tend wrapper. The wrapper executes
active/runtime active/daemon.mjs --cli. Other provider-launched MCP children
also inherited the Tend variable names. No credential values were emitted.

The exact registered command then ran against THE-5561's existing credential
and Unix socket. The probe sent initialize, waited for its response, sent
notifications/initialized, then tools/list. It negotiated 2025-11-25, returned
60 scoped tools, exited 0 when stdin closed, and wrote only the protocol-era
startup line. The remote daemon was ready on alpha.76, generation
60e8f58363ec3edce9e43378ca3bc968b1d51a42a651f01b15b4630cfc4701cd.
See the [sanitized probe receipt](mcp-night-probe.json).

This is evidence that the packaged runtime, wrapper, extant credential and
initialization/catalogue path work now. It is not a fresh Claude session
startup proof and does not prove why the historical child disconnected.

## What remains unknown

The original diagnostic does not retain the Tend child's stderr, exit status,
exact launch timestamp, initialization phase or transport frame. Narrow
retained daemon-log inspection recovered no matching original event. A
transient provider-to-child stdio event or initial daemon request failure
remains possible. Missing environment/PATH is not a supported general cause:
current matched processes and the exact wrapper proof demonstrate both.
A difference in the specific historical child environment cannot be ruled
out because that child's environment was not retained.

An initial audit probe incorrectly batched initialization and listing; it is
excluded from the historical inference. Only the correctly sequenced proof
above is the accepted successful probe.

The three archived Claude provider API ECONNREFUSED events belong to a
different layer. They contain no HTTP response or destination and do not
establish an MCP or Tend relay problem. Their separate
[launch evidence](worker-launches.md) preserves the connection class/retry
facts without inventing an endpoint.

## Distinct later outage

The Mac/devbox connection stopped returning live data around 05:03 local
(08:03Z cache timestamp); later SSH health probes required Google
reauthentication. Original provider MCP failures predate that loss of remote
observability, and CLI access worked during some original sessions. The
later outage belongs to AL-06 and cannot explain the initial MCP discovery
failure merely because both say a connection failed.

## Source paths and follow-up

- [Shared MCP registration](../../../../packages/tend/src/mcp-registration.ts):
  the registered command and provider-specific environment contract.
- [CLI MCP entry](../../../../apps/cli/src/mcp.ts): credential check, initial
  catalogue read, stdio initialization and failure output.
- [Claude program adapter](../../../../packages/tend/src/programs/claude-code.ts)
  and its launch-local registration proof.
- [AL-05](../../../alpha-launch/issues/05-tend-mcp-server.md): general modern
  MCP delivery and real supported-provider tests; existing alpha.62 proof
  does not reproduce this alpha.76 Linux episode.
- [NIGHT-01](../../issues/01-retain-mcp-startup-diagnostics.md): bounded,
  redacted child phase/exit diagnostics and packaged launch regression gates.

No missing-env implementation or network/auth repair is justified by the
available evidence alone.

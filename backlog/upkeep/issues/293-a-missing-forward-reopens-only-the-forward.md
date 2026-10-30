# UPK-293 — A missing local forward to the devbox re-opens only the forward; the SSH master stays up

ID: UPK-293
Status: done
Type: bug
Created: 2026-10-30
Project: upkeep

## Why

R-411 (report 243), a follow-up named in UPK-290. When the Mac's local forward socket to the devbox was briefly missing, the next request failed with "Was there a typo in the url or port?" (ECONNREFUSED/ENOENT). `daemon-channel-client.ts` reported every non-abort fetch error as a transport failure, so `machine-ssh.ts` `invalidateMaster` killed the healthy SSH master. The devbox then read "unreachable" until the redial landed (backoff up to `MASTER_REDIAL_CAP_MS`, 30 s). This was one of the causes of the constant "Reconnecting".

## What

- `ForwardTransport` and `TransportRecovery` gain `restoreForward(generation)`. When a request fails because nothing listens on the forward socket, the channel client asks for the forward back. If that works, it retries the request once and reports nothing. Otherwise, or if the retry also finds nothing listening, it reports the transport failure as before.
- In `machine-ssh.ts`, `restoreForward` runs `ssh -O check` on the control path. If the master answers, only the forward is re-installed (`-O forward`); the master and the snapshot stream are left alone. A failed check returns false, and the caller falls through to `invalidateMaster` and the redial. Concurrent calls share one re-install, and a forward grant that is already running is joined. Each re-install logs one line naming the machine and how many ms it took. The pool now takes an injected `now`.

Tests: `daemon-channel-client.test.ts` covers ECONNREFUSED and ENOENT (restored and retried, no report), a failed restore (reported as before), and a forward still missing after the restore (reported). `machine-ssh.test.ts`, with an injected runner, covers a live master (one more `-O forward`, master not killed, generation kept, request succeeds), two concurrent restores (one re-install), and a failing `-O check` (master retired as before).

## Comments

Landed in the commit carrying `R-411 · UPK-293`.

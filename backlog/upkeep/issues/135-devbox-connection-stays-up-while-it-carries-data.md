# UPK-135 — The devbox connection stays up while it still carries data, and reads retry across a reconnect

ID: UPK-135
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

R-211 (report 107). The Mac daemon retired its working devbox transport 28 times in one log, about once a minute, while the devbox sat idle. Each retirement failed every request in flight: agents lost the devbox's tools, boards and chats blinked, the app showed reconnecting. After three deadline misses on distinct paths, `daemon-channel-client.ts` probed liveness with `forwardTransportOver`'s `roundTrip`, which was `connection.runRemote(["true"])` — a brand-new ssh command (4-5 s on this Mac) instead of a test of the forward carrying the traffic — and retired the generation when it missed 15 s. The bulk lane retired after two consecutive deadlines. Nothing retried a read on the next generation.

## What

- Liveness is judged on the live channel. The client records when bytes last arrived on the current generation's forward: response headers, unary body chunks, conversation and board stream chunks.
- A missed deadline counts as evidence only when no bytes arrived on that generation while the request waited. Three such misses on distinct paths (two on the bulk lane) start one background probe.
- The probe pings `GET /v1/health` over the client's own forward (the bulk lane holds its lane open for it). A ping that answers keeps the generation with the "remote daemon is slow" line. The generation is retired only after two unanswered pings 30 s apart with no bytes in that window, with one line naming the last bytes, both ping times and the window. `ForwardTransport.roundTrip` is gone; `forwardTransportOver` no longer runs a remote command.
- A read in flight when its generation retires waits for the next generation (within the caller's signal, at most 30 s) and is retried once. Reads are the set the managed client admission already treats as reads (now one module, `transport/rpc-reads.ts`, plus `reports.list`), and `boards.present`. Writes still fail as before; streams reattach as before.

Tests: `apps/daemon/src/transport/daemon-channel-client.test.ts` (bytes arriving keep the generation with no ping; a ping that answers keeps it with the slow report; a quiet forward with two unanswered or refused pings 30 s apart is retired once with its evidence; bytes between pings keep it; bulk lane both ways; a read retried once on the next generation while a write fails; the caller's abort cancels a waiting or retried read), `apps/daemon/src/machines/remote-stations.test.ts` (liveness is a ping over the forward, never `runRemote`). Transport and machines suites green.

Size: install.

## Comments

- Landed in the commit that adds this ticket.

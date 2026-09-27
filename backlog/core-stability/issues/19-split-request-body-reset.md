# CS-19 — The daemon answers a request whose body arrives after its headers

ID: CS-19
Status: ready-for-agent
Type: bug
Priority: unprioritized
Created: 2026-09-23
Blocked by: none
Spec: [Core stability](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: headless run of main 615df5b3, 2026-09-23 (runbook §3 and §8.8)
Difficulty: M
Model: Opus 5.5
Effort: high

## Problem

The live harness uses Vite's own `/v1` proxy (`apps/desktop/vite.config.ts:9-20`).
Through it, about 40% of POSTs to the Bun 1.4.2 daemon over its unix socket
came back as `502 EPIPE`, because the daemon reset the connection. The proxy
streams the request body in a separate write after the headers. A forwarder
that buffers the body and sends headers and body in **one** write was clean
every time. That forwarder is the run kit's `live-harness.mjs`. Terminals
showed `attach failed · local` through the Vite proxy.

- The server is a plain `Bun.serve({ unix, idleTimeout: 0, fetch })`
  (`apps/daemon/src/transport/daemon-server.ts:1491-1505`). The RPC arm reads
  the body with `request.body.getReader()` in a loop and cancels the reader
  afterwards (`:1221-1245`, and `admitRpc` `:1339-1375`, which registers
  `request.signal` "abort" → `cancelBody`).
- The desktop shell is not affected as far as the code shows. It writes each
  request as one buffer (`native/tend-shell/src/desktop/uds.rs:602`). Other
  clients that stream a body are **not yet audited**, including Bun `fetch`
  with a streamed body on the source-publication path (`:1124`, `:1177`,
  `:1297`).

**Not reproduced in isolation.** On 2026-09-23 a minimal
`Bun.serve({ unix })` under Bun 1.4.2 answered 200/200 split-write requests.
That was true with `await request.text()`, with the same reader loop plus
`reader.cancel()` and an abort listener, and over 300 keep-alive requests
through `node:http` with `flushHeaders()` followed by a delayed `end(body)`. So
the trigger lies in something the real server does that the minimal one did
not. Candidates are the `request.signal` abort path firing early on a
half-received body, `handlers.child(cancel)` teardown, or the response
arriving before the body is drained. The first job is a failing test against
the real server.

Evidence: [attach failed · local through the Vite proxy](../evidence/2026-09-23-headless-run/vite-proxy-attach-failed-and-zellij-wizard.png).

## Outcome

Any HTTP/1.1 client may send its body in as many writes as it likes, and the
daemon answers it. The dev harness works through Vite's stock proxy, with no
buffering forwarder.

## Acceptance criteria

- [ ] A failing test first. Start the real daemon server (the
  `daemon-server.test.ts` fixture) on a unix socket, send N≥200 `POST
  /v1/rpc/<cheap procedure>` requests with the headers and body in separate
  writes (and a keep-alive variant), and assert every one gets an HTTP
  response. If it cannot be made to fail against the real server either, close
  as not-reproduced with the test kept as a guard, and record the harness
  conditions tried.
- [ ] The fix makes that test pass 100% over at least 3 runs. Proof: the test.
- [ ] Every in-tree client that can stream a request body to the daemon is
  listed in the PR with its write pattern.
- [ ] Live proof: the harness runs through `apps/desktop/vite.config.ts`'s
  proxy unchanged, and a Shell attaches and a New worker starts. Screenshot
  under `../evidence/`.

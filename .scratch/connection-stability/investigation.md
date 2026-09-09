# Connection stability investigation — 2026-09-09

A chat reconnect banner was observed in the live Mac app while its main board
continued updating. The reported recurring ~30-second cadence has not been
reproduced in an instrumented run. Four independently reproducible
recovery/heartbeat/resume defects were found and fixed locally. No installed app, user configuration, or deployed relay
was changed.

## Findings and changes

1. A board stream ending halfway through an NDJSON record was a permanent
   protocol failure instead of a reconnectable interruption. On mobile it also
   discarded the last snapshot. The shared decoder now identifies truncation;
   both clients use their existing bounded recovery policies and fetch a fresh
   snapshot. Complete invalid envelopes remain labeled refusals, and build skew
   remains terminal. No wire format changed.
2. Concurrent mobile resume/retry calls each opened another replacement stream.
   The new regression observed four total opens where two were expected. Retry
   now fences the old generation before awaiting renewal, aborts requests still
   waiting for headers, and shares one replacement attempt.
3. The relay constructed stream-backed 204/205/304 and HEAD responses. This is
   invalid for bodyless HTTP responses, including the phone's 204 heartbeat.
   Bun's HTTP server masked the defect by discarding the body; direct core tests
   exposed the retained stream. The relay now returns a null body and cancels
   the upstream flight, releasing its ticket even if upstream never sends end.
   The Worker already passes through null bodies, so it needs no separate fix.

4. Returning to a healthy phone page calls `retry()` through visibility,
   pageshow and online events. That entry point immediately published
   `unavailable`, causing the “daemon lost” banner and inert stage before the
   replacement request had even answered. Resume now retains the ready screen
   during replacement; an already-lost connection still blocks mutations until
   a fresh snapshot. The regression dispatches real lifecycle events while
   replacement headers are pending, and observed `unavailable` before the fix.

Connection diagnostics now record board/chat outcome, elapsed time and byte
count; the page adds HTTP status, the desktop native bridge identifies UDS
transport failures, and the sealed line logs its close code, age and pending
request count. Logs omit URLs, socket paths, session IDs, credentials and
message content. Page diagnostics are visible under `[tend connection]` in Web
Inspector; desktop transport diagnostics use the same prefix on native stderr.

## Investigation boundaries

HTTP idle timeouts are disabled in the daemon and phone gateway; streams have
60-second keepalives. The relay's application ping/pong cadence is 30 seconds,
with a separate 10-second pong deadline. Inspection did not establish a failing
ping path. Cloudflare documents that an active streaming response has no
30-second wall-time limit; `waitUntil`'s limit applies after completion or
disconnect ([runtime limits](https://developers.cloudflare.com/workers/platform/limits/)).
No speculative timeout increase was made.

Read-only macOS log inspection found generic native/WebKit events but no
useful application stream-failure diagnostics. Live UI inspection caught
“The connection dropped — reconnecting” on a remote conversation while the
main board continued updating. This establishes a chat-specific interruption
at the UI, not a daemon exit or a measured 30-second transport failure.

The remote conversation route was traced through the reading daemon and its
channel client. The request deadline is cleared after headers; it is not a
stream lifetime limit. No periodic chat cancellation was established in the
remote supervisor. Protocol refusal, remote transport interruption and source
closure still need to be distinguished with a capture. The source fixes improve
recovery but do not establish what initiates the reported drops.

## Verification

- Red regressions observed overlapping replacement streams, lost snapshots/no
  recovery on truncated mobile records, missing desktop recovery, and non-null
  relay bodies. The corresponding corrected regressions pass.
- Final focused desktop/page/board/chat/phone-client run: 143 tests passed.
- Conversation acceptance (`TEND_ACCEPTANCE=1`): eight tests passed, including
  real-socket streaming, prompt/dialog flow, restart/revive, and archive/restore.
- Native Cargo suite: 128 tests passed, one existing ignored test; includes ten
  real Rust ↔ TypeScript seal/proxy tests, dropped-line redial, slow readers,
  cancellation, uploads, and a 64 MiB transfer.
- Type checks, dependency boundaries, desktop/mobile frontend builds, and native
  plus Linux sidecar builds pass. Builds reused existing dependencies; none were
  installed.
- Cloudflare workerd execution was skipped because Wrangler is unavailable.
  The shared relay contract is covered directly and through the local Bun relay.
- Full `bun test`: 4,082 passed, 98 skipped, zero failures across 313 files
  (929.82 seconds). Log: `/tmp/tend-full-tests-final.log`.
  The initial run overlapped the parser-classification edit and failed the
  truncation regression with the older parser still loaded; this final run
  started fresh and completed without concurrent runtime source edits.

## iPad simulator evidence

An isolated QA Tauri app paired through an isolated daemon/gateway/relay, using
an iPad Pro 11-inch (M5), iOS 26.5. XCTest passed a 95-second quiet-use check,
three background/foreground cycles, cold relaunch, and the inherited Settings
checks. Daemon events show one uninterrupted board stream from
13:14:37.803Z to 13:16:28.138Z (~110 seconds), ending at deliberate termination;
a new stream opened on relaunch at 13:16:31.122Z. No recurring 30-second drop was
observed. This was an empty-board scenario, not a busy real conversation or a
physical Wi-Fi/relay test.

Evidence: `/private/tmp/tend-connection-ipad-20260909-final/provenance.json` and
`attempt-081fb5f4/launcher.xcresult` under that directory. The final attempt and
its cleanup passed; its simulator was shut down and original appearance restored.
An earlier attempt was deliberately cancelled to extend the inherited 90-second
XCTest allowance and remains recorded as failed.

The test harness needed temporary-copy adjustments: exclude unrelated example
directory symlinks from its source inventory, locate the moved relay-origin
literal in `launcher.js`, and allow 240 seconds for XCTest. No maintained
harness source changed. The simulator exercised the initial mobile recovery
patch; subsequent truncation classification and desktop refinements were checked
by the final focused tests and builds.

## Changed paths

- `packages/renderer/src/boards/board-stream.ts`
- `packages/renderer/src/client/page-client.ts`
- `packages/renderer/src/client/page-client.test.ts`
- `apps/desktop/src/tauri-client.ts`
- `apps/desktop/src/tauri-client.test.ts`
- `native/tend-shell/src/desktop/board_stream.rs`
- `native/tend-shell/src/connection/line.rs`
- `apps/relay/relay-core.ts`
- `apps/relay/relay.test.ts`
- `apps/relay/relay-suite.ts`
- `.scratch/ipad-connection-repair/issues/01-relay-heartbeat-response.md`
- This investigation record.

Next investigation step: capture a drop with the physical iPad connected, unlocked, and
the affected chat visible. Shipping/installing these changes is separate work.
Xcode listed the paired iPad Air (5th generation), but attempting to inspect its
processes failed with CoreDevice error 4000 / connection reset by peer. This did
not establish anything about Tend's own connection. Cable/unlock readiness was
requested before further live inspection.

## Physical iPad capture — 2026-09-09

The user clarified the acceptance criterion: brief interruptions must heal in
background, preserving a fast, smooth, usable screen; recovery after presenting
an error screen is insufficient.

Connected iPad Air (5th generation), iPadOS 26.6.1. Native Tend PID 27194;
its visible WebContent process was 27202. Read-only device logs started at
10:44:45 local time (13:44:45Z), with Safari Web Inspector attached at 10:46:52.
Raw capture stays outside the repository at `/tmp/tend-ipad-live-20260909.log`.

- Web Inspector confirmed repeated HTTP 500 responses from
  `/v1/session/heartbeat`. Device logs show the regular approximately 15-second
  cadence (10:45:21, :36, :51, 10:46:06, :22, :36, :52, and onward).
  This matches the locally fixed relay bodyless-response defect; the deployed
  relay has not been changed. Heartbeat failures are swallowed by the page's
  heartbeat loop, so this observation alone does not establish a board reset.
- A conversation stream appeared failed in Web Inspector after transferring
  5.07 MB in 2.29 seconds. The related task “Debug unstable iPad session” separately
  replayed the affected live snapshot: 5,316,327 bytes against the shared
  4,194,304-byte line limit, producing “a line outgrew the wire's bound.” Both
  clients convert that rejection to the generic chat reconnect path. The local
  recovery fixes here do not change that limit or implement large transcripts.
- The board-like long-running resource completed at 10:47:31 after transferring
  20,277,980 bytes over its lifetime; subsequent network inspection showed session
  renewal and a replacement board request. This byte count is cumulative, not a
  single-record measurement. User navigation/resume versus involuntary closure
  has not yet been distinguished.
- At 10:48:21, WebKit reported background suspension of the visible web process
  and networking process. These are suspension events, not evidence of a crash.

The user confirmed the full “daemon lost / Retry” state, observed after one
heartbeat 500 but not after others. This is a board/client availability symptom,
separate from the conversation-only oversize rejection. Exact timing was not
provided. A short background/foreground transition occurred at 10:47:01; the
board resource completed at 10:47:31. The capture does not prove their causal
relationship or identify the board's closure reason.

The collector is no longer running; the saved log's final event is 10:48:22.
No installation or deployed-system mutation was performed. The resume fix was
made after the physical capture, so it has not been exercised on this device.
After that final change: 85 related client tests passed, UI type check passed,
and mobile frontend build passed (existing chunk-size warning). The earlier
4,082-test full-suite pass predates this small resume change.

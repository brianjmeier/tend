# Bun's WebSocket corrupts a frame after ~18 MB, breaking the seal

Status: resolved

Found 2026-09-03 while proving the launcher's full-buffer abort path
(`tend/launcher/src-tauri`). Nothing in the shell was at fault.

## Cause and fix (2026-09-03)

The door's backpressure ceiling was blind to its own backlog. `answer-frames.ts`
waits before every chunk while `out.buffered()` is over `ANSWER_SEND_CEILING_BYTES`
(4 MiB), but `sealed-door.ts` wired that straight to the transport's
`getBufferedAmount()` — and `enqueue` takes a frame into an asynchronous
seal-and-send chain and returns `true` at once, so everything accepted but not
yet sealed was invisible to the ceiling. A fast answer therefore never paused:
the socket's buffered bytes climbed past the ceiling (9.4 MB measured against a
4 MiB limit) and on past Bun's `backpressureLimit`, whose default is 16 MB, and
at that boundary a frame is delivered with the right length and the wrong bytes,
so the seal's counter refuses it with 4400. Confirmed by dose-response: at the
default limit a 32 MB answer failed 2/2, at `backpressureLimit: 8 MB` it failed
sooner, and at 64 MB it passed 2/2 — the threshold tracks the option, so the
corruption is Bun's, but reaching it was ours. The fix is one change in
`sealed-door.ts`: count the bytes the chain still owes and add them to what the
transport reports, so the existing 4 MiB ceiling actually holds and no socket
ever nears the limit. `a_large_answer_crosses_the_seal_whole` in
`launcher/src-tauri/tests/interop.rs` streams 64 MiB and asserts it arrives
whole and the line survives; revert the `buffered()` change and it fails.

## What fails

A sealed line carrying one large streamed answer dies at roughly **18 MB
cumulative** with the phone's own opener refusing a frame:

```
4400 a frame that is not the next one from the other end
```

The phone is not miscounting. Measured, on both ends of one line:

- **Right length, wrong bytes.** Checksums taken in `home.ts` immediately before
  `ws.send()` and in the Rust `Opener::open` immediately before `decrypt` match
  frame-for-frame, in order, until one frame arrives with the **expected length
  and different content**.
- **Not a skip, not a reorder.** On the failing frame, decrypting with every
  nonce within ±40 of the expected counter opens nothing.
- **Nothing was dropped at the API.** Across 618 backpressured sends,
  `ws.send()` returned `-1` (enqueued) every time and never `0` (dropped), and
  `getBufferedAmount()` grew by exactly one frame per call.
- **Not a backpressure artefact.** It still fails with `openSealedDoor`'s
  `buffered()` hook supplied, and with a gate that waits for
  `getBufferedAmount()` to reach zero between turns.

The threshold tracks bytes, not frame size or pressure: it broke at **287 frames
× 64 KiB** (17.9 MiB) and at **4384 frames × 4 KiB** (17.1 MiB).

## Repro

`tend/launcher/src-tauri/tests/interop.rs`, test
`an_answer_nobody_reads_is_dropped_and_the_line_carries_on`. As committed it
stays under the ceiling on purpose (1024 chunks of 4 KiB, then the stream parks
so a cancel still counts). To reproduce, make `/v1/flood` in `tests/home.ts`
unbounded and large, and give the poll room:

```ts
async pull(controller) {
  controller.enqueue(new Uint8Array(64 * 1024))
  await Bun.sleep(0)
},
```

and raise the test's deadline from `Duration::from_secs(5)` to `40`. It then
fails in about three seconds, with **no instrumentation on either side** — the
`/v1/aborted` poll comes back as the door's 502 text instead of JSON. Note that
at the 5 s deadline the same unbounded flood often fails by *timeout* instead,
which masks the fault as a slow test.

To see the divergence rather than the symptom, three temporary edits:

```ts
// tests/home.ts, inside send(), before ws.send(bytes)
let sum = 0
for (const b of bytes) sum = (sum + b) % 4294967296
console.error(`OUT ${bytes.byteLength} ${sum}`)
```

```rust
// src/seal.rs, Opener::open, before the decrypt
let sum = sealed.iter().fold(0u32, |a, &b| a.wrapping_add(b as u32));
eprintln!("IN {} {} {}", self.heard, sealed.len(), sum);
```

```rust
// src/seal.rs, in the decrypt's map_err: which nonce, if any, opens it
for n in 0..40u64 {
    for cand in [self.heard.wrapping_add(n), self.heard.wrapping_sub(n)] {
        if self.key.decrypt(Nonce::from_slice(&nonce_for(cand)), sealed).is_ok() {
            eprintln!("opens with {cand}, expected {}", self.heard);
        }
    }
}
```

Align the two logs by index — the home's first frame is the 147-byte welcome,
which the phone opens as the 16-byte proof inside it — and the first divergence
is the corrupted frame. `cargo test` hides stderr for passing tests, so read the
output from a failing run.

Seen on: **Bun 1.3.2**, **tokio-tungstenite 0.26.2** (tungstenite 0.26.2),
macOS 26.6.2 arm64, loopback.

## What it means in the field

A phone that streams ~18 MB over one sealed line drops that line with a 4400.
`LineKeeper` redials on the next request, so it **degrades rather than breaks** —
the answer in flight is lost and the page's retry ladder picks it up. Still, it
is a reproducible seal failure on a path we expect to carry long board streams
and large assets.

Which paths are exposed: the ones Bun serves — the Mac's own `/pipe`
(`src/phone-gateway.ts`, `ARM_PIPE_PATH`) and the Fly relay
(`relay/relay.ts`, `Bun.serve`). The Cloudflare Worker relay does **not** use
Bun's server WebSocket (`relay/worker.ts` uses `WebSocketPair`), so it is
presumed clear until someone measures it.

## Two hypotheses to check first

1. **Does Bun copy or merely reference the `Uint8Array` on an enqueued (`-1`)
   send?** If uWS retains the view instead of copying it, anything that later
   reuses or collects that memory would rewrite bytes already queued — which
   matches "right length, wrong content" exactly. Cheap test: hand `ws.send` a
   defensive copy (`new Uint8Array(bytes)`), or hold every sent buffer in an
   array for the run, and see whether the corruption stops. Note that the
   relay forwards a pipe frame as a *view into the message it just received*
   (`relay-core.ts`, `phone.send(chunk.data)` where `chunk.data` is
   `frame.subarray(4)`), so if this hypothesis holds the Fly relay is exposed
   even more directly than the arm's own door, and a copy there is the first
   thing to try.

2. **Narrow send side vs receive side.** Both *application* endpoints are
   already instrumented above and they disagree, so the next probe has to sit
   below them: a loopback capture (`tcpdump -i lo0 -w`) matched against the
   sequence logs, or a dump of the raw payload at the tungstenite layer before
   it reaches `Opener::open`. That splits "Bun wrote the wrong bytes" from
   "tungstenite delivered the wrong bytes" and points at the right upstream.

# Desktop interaction latency audit

Recorded 2026-10-05 (local date), production renderer `0.0.1-alpha.70`, Chrome
154.0.8037.98, macOS arm64, 1440×1000. The baseline is commit `4523f638e`
(the chat intent PR); the final capture includes this audit's Stop intent and
board preloading changes. The desktop browser runs the actual renderer, HTTP
client and isolated daemon. The fake agent replaces only the Pi executable.

The final run covers **20 interaction cases and 101 samples**. Every sampled
DOM feedback case except first-board creation is below 16ms. This does **not**
establish that every interaction paints within 16ms: sidebar navigation has a
35.0ms next-frame outlier, and single samples cannot establish a reliable tail.
Neither production capture observed a browser long task. This small fixture is
not evidence about large transcripts, real provider starts or arbitrary views.

## Changes supported by the measurements

- Stop waited for the abort RPC: 310.6ms when the RPC was held for 300ms.
  It now uses `useIntents` to show `Stopping…` immediately, suppress duplicate
  presses and clear pending feedback when answered. Ten held-RPC samples stay
  at or below 1.6ms; the composer remains usable. Provider facts stay authoritative
  until the stream changes. Failures still arrive through the controller's notice.
- Cold board loading took 321.1ms. A visible conversation now starts loading its
  board module in the background. An already loaded component renders directly,
  avoiding an initial lazy suspension. First-board availability is now 23.6ms,
  and ten existing-board opens stay at or below 4.2ms. Preloading mounts no canvas,
  presence subscription or board resources; those still follow the visible view.
  The tradeoff is retaining the board module once a conversation is visible.

## Recorded timings

All numbers are milliseconds, rounded to one decimal. The DOM columns use the
browser input event timestamp through the first matching DOM state. The frame
column records the next RAF opportunity after that state, **not compositor paint**.
The baseline/final counts differ for Stop; warm opens and the 500-shape case were
added in the final capture. Ten samples support a nearest-rank p95 (here the max);
counts of one are smoke observations. No gate claims p95 from one observation.

| Interaction | Before DOM max | Final n | Final DOM max | Final next-frame max |
| --- | ---: | ---: | ---: | ---: |
| sidebar-navigation | 9.2 | 10 | 8.3 | 35.0 |
| open-chat | 11.9 | 1 | 10.9 | 15.2 |
| composer-typing | 0.2 | 10 | 0.2 | 10.3 |
| model-menu-open | 2.4 | 10 | 2.5 | 15.3 |
| provider-tab | 1.2 | 10 | 1.0 | 15.4 |
| model-search | 0.5 | 10 | 0.6 | 10.3 |
| jump-menu-open | 4.7 | 10 | 4.3 | 15.5 |
| jump-search | 1.8 | 1 | 1.7 | 6.0 |
| effort-menu-open | 2.7 | 1 | 2.2 | 15.0 |
| send-optimistic-feedback | 3.6 | 1 | 3.4 | 15.4 |
| stop-feedback-with-held-rpc | 310.6 | 10 | 1.6 | 15.2 |
| continue-feedback-with-held-rpc | 1.1 | 1 | 1.2 | 15.2 |
| permission-answer-feedback | 1.6 | 1 | 1.5 | 15.0 |
| board-open | 321.1 | 1 | 23.6 | 32.3 |
| board-reopen-warm | — | 10 | 4.2 | 15.3 |
| board-tool-selection | 1.3 | 1 | 1.1 | 14.9 |
| board-draw-preview | 16.0 | 1 | 7.9 | 8.2 |
| board-tool-selection-500-shapes | — | 10 | 3.4 | 14.6 |
| archive-feedback-with-held-rpc | 3.4 | 1 | 3.2 | 15.3 |
| split-pane | 6.8 | 1 | 5.2 | 15.4 |

Send, Stop, Continue, permission answering and archive hold the real RPC route
for 300ms; their feedback measurements stop at local pending/optimistic state.
First-board availability includes real creation and streamed daemon state.
Typing is native textbox-value feedback, whereas model search observes derived
result content. Search, menu, tool and board cases should not be interpreted as
an end-to-end benchmark for provider configuration.

## Remaining work toward the 16ms target

1. **First-board creation:** it still waits for `board.patch` and the streamed
   board before displaying a canvas. Project the new empty board through
   `useIntents`, keep it usable while creating, and retire/rollback the projection
   on acknowledgement or refusal. Measure pending feedback with a held RPC and
   independently prove the durable board; do not simply lower the measurement goal.
2. **Navigation frame delay:** DOM feedback max is 8.4ms but the next-frame max
   is 35.0ms. Profile cold styles/fonts, layout/raster work and snapshot fan-out
   in a representative production trace. Optimize the measured cause. The
   observer and RAF timings alone cannot attribute this delay to React.
3. **Broader stress and platforms:** repeat representative 1,000+ message
   streams, large model catalogues, complex authored views, continuous board
   gestures, request forms, attachments, terminal transitions and error/retry
   paths. Then measure the native shell and physical phones/tablets. Browser
   simulation does not establish those platforms' latency.

## Framework decision

A Solid rewrite is premature as the latency remedy. The major measured gaps
were waiting for acknowledgements and cold code loading. Those costs remain
with another framework. Solid's targeted reactive updates could reduce broad
rerenders, but this audit's normal production React build does not emit Profiler
CPU durations (`reactMs: null` means unavailable). It cannot establish a React
rendering bottleneck or the benefit of replacing the framework.

If CPU profiling identifies substantial React render work, compare one real
streaming transcript/composer/menu/board slice in Solid with a React version
using narrower subscriptions. Include mount cost, input-to-paint tails, memory,
station reload correctness and implementation complexity. Choose a framework
from that evidence rather than extrapolating this fixture.

References: [Solid fine-grained reactivity](https://docs.solidjs.com/advanced-concepts/fine-grained-reactivity),
[React Profiler production limitations](https://react.dev/reference/react/Profiler),
[browser rendering work](https://web.dev/articles/rendering-performance).

## Reproduction and evidence

[Run instructions and metric definitions](../../tooling/benchmarks/interaction-latency/README.md).
Committed [baseline summary and samples](evidence/before.json) and
[final summary and samples](evidence/after.json) retain event timestamps,
input delay, feedback and next-frame timings. The complete local captures are
`.cache/verification/interactions/before-optimization/` and
`.cache/verification/interactions/final-stable-boundary/`, including screenshots, ARIA,
production bundles, traces, doctor, cleanup and error logs. Both complete runs
report zero blockers, zero page errors, no external requests, and removal of
owned scratch state and sockets. Timing uses in-browser timestamps; the earlier
Playwright wall-clock smoke measurements are not an input-latency baseline.

Inspected final screenshots:

| Model menu | Pending Stop | 500-shape tool selection |
| --- | --- | --- |
| ![Model menu](evidence/model-menu.png) | ![Stop pending](evidence/stopping.png) | ![500 shapes](evidence/board-500.png) |

## Verification

- Held-abort behavior regression: immediate feedback, duplicate press suppression,
  usable draft, and pending-state cleanup after acknowledgement.
- Warm-board behavior regression: immediate canvas, no presence while closed,
  presence released on unmount.
- `bun run test:ui`: 3,020 tests passed across 211 files.
- `bun run check-types:core`, `check-types:ui` and `check-deps`: passed.
- The final isolated production capture passed doctor, all 20 cases, browser
  error checks and cleanup; raw samples and the inspected screenshots are retained.

## Changed paths

- `packages/renderer/src/sessions/SessionSurface.tsx` and its behavior test:
  Stop intent feedback.
- `packages/renderer/src/boards/LazyBoardCanvas.tsx`, `Stage.tsx` and
  `Stage.test.tsx`: module preloading and visible resource lifecycle.
- `tooling/benchmarks/interaction-latency/`: production fixture, browser probe,
  driver, summarizer and reproduction instructions.
- `.scratch/interaction-latency/`: report, retained samples and screenshots.

The same-chat edit shell regressions belong to the parent chat intent PR.
No framework rewrite is proposed. First-board intent projection and the
navigation frame profile remain open work toward the 16ms target.

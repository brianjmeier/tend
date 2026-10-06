# Interaction latency audit

Run from the repository root with existing Bun 1.4.2+, repository dependencies,
Playwright and Chrome/Chromium:

```sh
bun tooling/benchmarks/interaction-latency/run.ts
bun tooling/benchmarks/interaction-latency/summarize.ts /absolute/path/to/evidence/samples.json
```

`run.ts` accepts an optional evidence directory. Set `TEND_CHROMIUM` to an
existing browser executable when Chrome is not at the macOS default path.
No installation is performed. Each run creates its own HOME, daemon world,
stations, Unix socket, loopback listener and browser session. It builds and
runs the production renderer and page client, using the acceptance world's
real daemon owners and catalogue routes. Only the agent executable is a double,
at the shipped Pi transport boundary. It has two labels and one static model.
The copied fixture normalizes the native model id rather than changing the
shared acceptance fixture. Authored station code remains generic Tend SDK code.

Run measurements alone, without simultaneous builds or test suites. The run
captures screenshots, ARIA snapshots, a Playwright trace, daemon identity,
browser errors, samples and cleanup evidence under `.cache/verification/interactions`.
Errors and external network requests fail the run. A blocker retains the probe
and ARIA state and fails rather than silently skipping the scenario. The parent
owns its child process and closes the browser, daemon and temporary HOME.
The installed app, default socket and daily configuration are never selected.

The 16ms budget applies to immediate local feedback, not completion of an
agent command or daemon mutation. A capture listener records the browser event's
own timestamp. A MutationObserver plus a microtask finds the first specified
DOM state, and requestAnimationFrame records the next frame opportunity.
Playwright waits, screenshot capture and RPC preparation are outside the timed
interval. Input delay and time from capture to feedback are retained separately.
Typing measures the native textbox value; search measures derived result content.
They are different signals. A full visual change can incur layout/raster work
after its DOM state changes. The next RAF is not a compositor paint timestamp.
Event Timing is retained for diagnostics, not presented as a per-scenario INP
score. The normal production React build does not emit Profiler durations.

Send, Stop, Continue, permission answering and archive inject a 300ms delay
in their actual RPC route to distinguish immediate feedback from completion.
The first board-open measurement includes creation of an empty board and its
arrival through the real stream; warm opens are measured separately. A second
board case fills the supported limit of 500 shapes (one user-drawn rectangle
plus 499 SDK-added rectangles). This checks tool selection under a larger
rendered surface, not complex HTML/Mermaid shapes or continuous dragging.

Counts of one are smoke measurements, not percentile estimates. At least ten
samples are required for a p95. This desktop browser fixture does not establish
native Tauri latency, physical phone/tablet behavior, real provider startup,
remote transports, large transcripts or arbitrary authored station views.
Recorded evidence and remaining work are in
[the audit report](../../../.scratch/interaction-latency/README.md).

# UPK-371 — The "main thread was busy" warning measures only the main thread and names the call that held it longest; the archive listing is built once per revision

ID: UPK-371
Status: done
Type: bug
Created: 2026-11-06
Project: upkeep

## Why

R-505 (report 222). On 2026-11-06 the devbox daemon logged "the main thread was busy 51–96%" every minute while Fixers' and Reviewers' session roster reads took 30–180 s, three times stopping a Fixers pass at 180 s. The busy line named only the most-called procedures (sessions.archived, permissions.judge, boards.present, requests.list), not who held the thread.

Measured on the devbox (pid 3521933, 20 s of `/proc/<pid>/task/*/stat`): the main thread used 3.63 s and the allocator, JIT and GC threads 1.3 s more, so `process.cpuUsage()` (whole process) overstated the main thread's share by about a third. In the same hour no daemon procedure's synchronous step held the thread over 50 ms (only `sessions.transcript`, at most 163 ms); the busy time is spread across many short steps and work after awaits. A profile of the report's call mix against 600 archived sessions put boards.present at 0.7 ms, sessions.transcript at 1.8 ms and the local sessions.archived at 0.01 ms per call (the local listing was already cached by array identity), while the routing layer's `collectArchived` rebuilt the archive claims (two `JSON.stringify` per archived session) on every sessions.archived and on every session-targeting call it routes.

## What

- `runtime/main-thread-cpu.ts`: the watch's CPU reading is `process.threadCpuUsage()` (the main thread only), falling back to `process.cpuUsage()` on a runtime without it. Wired in `daemon-sidecar.ts`.
- `watchMainThread` adds each call's held time to its minute tally, and the busy line now reads `…busy N% of the last 60 s; <call> held it M% of the minute, and named calls K% in all. Most called: …`, or `; no named call held it` when none did. The accounting is still each call's synchronous step.
- `createInstallationArchiveCache(onClaimsBuilt)` rebuilds the claims only when a source's listing changes (by identity; an unchanged revision answer keeps its listing) or a source leaves. The router counts each build as an "archive listings" load, so the busy line names it.
- Not done: no judge or verdict step holds the thread long, and there is no off-thread mechanism (UPK-353 left that to the Rust rewrite), so nothing moved. The station roster read is station code making many daemon calls in sequence; the next busy line names its owner.

## Comments

- Tests: `machines/archive-listing-load.test.ts` (40 sessions.archived calls at one revision over 120 archived sessions build the listing once, counted through the watch's load tally), `runtime/main-thread-cpu.test.ts` (a worker thread spinning 600 ms is left out of the main thread's reading; the fallback), `runtime/main-thread-watch.test.ts` (the holder and its share).

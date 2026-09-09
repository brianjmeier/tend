# Streaming performance regression contracts

Run the automated gates with ordinary `bun test` (they are discovered by the normal suite), or target them:

```sh
bun test tooling/benchmarks/mobile-streaming-performance.test.ts packages/renderer/src/sessions/mobile-conversation-performance.test.tsx
```

The tests use synthetic conversations, an isolated daemon, the ordinary page client, and a fetch-boundary mobile link simulator. No installed provider, account, device, or private history is accessed. The simulator applies 120ms response latency, 128KiB/s per-response throughput, and 1KiB delivery fragments. This is a reproducible constrained connection, not a full radio/network emulator or a measurement of sealed encryption overhead.

Assertions describe observable performance, not how it is achieved:

| Interaction | Regression gate |
| --- | --- |
| Open a conversation as its history grows 10× | Under 32KiB transferred; growth under 25%; usable newest content present |
| Process the opening answer | Under 96KiB of decoded answer data |
| Open recent work on the mobile link | Usable answer within 1.5 seconds |
| Read conversation while a multi-megabyte board downloads | Answer within 1.5 seconds; previous complete board stays visible |
| Repeatedly close and reopen a mobile conversation | Retired downloads stop, no late visible updates, fresh useful views remain within download budget |
| Open part of a multi-megabyte result | Under 128KiB transferred and decoded; useful original content within 1.5 seconds |
| Open phone (390px) and tablet (820px) UI | Recent work and enabled composer within 1.5 seconds; total download under 64KiB |

The harness is the only place that knows how to assemble test daemon services. Tests do not inspect codec frames, cache contents, scheduler calls, entry-count defaults, private fields, or implementation constants. A different implementation that meets these outcomes should still pass.

Latency is measured after fixture creation, using a generous interaction ceiling rather than exact timing or a machine-relative baseline. Byte budgets provide stable primary gates; the latency ceilings catch stalls and major CPU/responsiveness regressions. Failures are not retried or averaged away. The UI cases run in the DOM test environment: they cover React content/composer readiness at mobile breakpoints, not browser layout, actual paint, mobile heap/RSS, battery use, thermal throttling, or physical iPad performance.

For exploratory timing and allocation observations, retain `bun run tooling/benchmarks/streaming.ts`. Its diagnostic measurements are separate from these outcome-based gates. Change a gate only when the interaction budget intentionally changes, not merely to accept a slower run.

The board contention gate also waits up to 30 seconds for the complete board and verifies its exact authored draw. This makes dropping or permanently stalling the update a failure, even if conversation reads stay fast. The test has a 35-second overall timeout.

`.github/workflows/streaming-performance.yml` runs all seven gates on pull requests and main after `bun install --frozen-lockfile`. `effect` is an existing declared/locked runtime dependency; a checkout without its dependencies cannot assemble the isolated daemon. No additional dependency was introduced for these tests.

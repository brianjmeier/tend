# Backend review benchmarks

The [cross-platform follow-up](backend-cross.md) measures four simultaneous
Linux links, a fifth cache hit and sustained load from 100 agents. The
same-platform timings below predate the restart and download fixes.

**Compiling the daemon helps with a mixed workload.** With 100 agents the
fully native build completed 17.6% more turns per second than Portable.
Core completed 19.7% more. Core and Native were close enough that the
choice between them should depend on startup and memory. On a slow
connection, Portable still saves about 70 MiB on the first transfer.

The [individual trials](backend-review.csv) include one diagnostic run
per build before the fixes for mixed roles, 129 boards and idle linking.
The tables report medians after the fixes. A single earlier run gives
context but cannot establish a precise speedup. All runs
used Bun 1.5.0 on an Apple M4 Max with 48 GiB of memory. Portable bundles
JavaScript. Core compiles the daemon. Native also compiles the bundled
roles and toolkits. The three variants came from the same checkout within
each comparison.

## Mixed roles and inherited settings

Six rounds per build, once in each possible order. Each trial starts
34 Agents, 33 Readers and 33 Reviewers, plus their MCP helpers. Home gives
Agents and Reviewers the Reading toolkit and Readers the GitHub toolkit.
A fourth assignment gives Builders the Tunnels toolkit even though no
Builder is running. The harness checks each agent's role and the source
of its inherited tools in the daemon's live data.

| 100 agents                                |  Portable |      Core |    Native |
| ----------------------------------------- | --------: | --------: | --------: |
| Before, turns/s in one trial              |      21.7 |      46.1 |      32.6 |
| After, turns/s                            |     125.4 |     150.2 |     147.5 |
| Start agents and complete first wave      |    2.92 s |    1.93 s |    1.89 s |
| 95th percentile completion                |    757 ms |    629 ms |    643 ms |
| Slowest health request during setup       |    376 ms |    158 ms |    162 ms |
| Slowest health request during timed waves |    284 ms |    218 ms |    212 ms |
| CPU per trial                             |   13.81 s |   11.26 s |   10.89 s |
| Peak process RSS                          |   518 MiB |   336 MiB |   298 MiB |
| Sum of process RSS after work             | 8,082 MiB | 6,288 MiB | 6,289 MiB |

A role now reuses the tools computed for its own ordered list of toolkit
assignments and their origins. The cache keeps the current and previous
roster passes, so switching between gardens preserves both selections.
A new registry or MCP configuration replaces the cache.

## 129 distinct boards

Three rounds per build with 43 agents of each role. After the first wave,
each agent writes a unique board through `board.describe`. The harness
checks all 129 descriptions after four timed waves. The board write phase
is timed separately. Home's own board is additional.

| 129 agents                                | Portable |     Core |   Native |
| ----------------------------------------- | -------: | -------: | -------: |
| Before, turns/s in one trial              |     25.9 |     34.7 |     35.2 |
| After, turns/s                            |    102.8 |    121.3 |    118.0 |
| Write 129 boards                          |   267 ms |   187 ms |   187 ms |
| 95th percentile completion                | 1,191 ms | 1,008 ms | 1,043 ms |
| Slowest health request during timed waves |   423 ms |   354 ms |   377 ms |

The old 128-text cache performed 1,290 unnecessary parses in ten passes
over 129 unchanged boards. The regression test counts zero extra parses
at 128, 129 and 256 boards. It also checks that a removed board is evicted
and that an edit is parsed. Each toolkit reader gets a private copy of
its parameters, even when two gardens share a starter board.

## Cold linking

Each of three trials per build links two fresh local peers. The first
starts with no archive on disk or in cache. The second reuses the verified
archive and still receives a complete transfer. A local SSH stand-in
executes the normal shell commands against separate temporary homes.
Timing runs from requesting the link until the correct build connects
and reports a steady state. The test checks the placed digest, then
checks that the cached file kept its identity, size and modification time.

| Same-platform link                               | Portable |      Core |    Native |
| ------------------------------------------------ | -------: | --------: | --------: |
| Compressed archive                               | 71.0 MiB | 138.8 MiB | 140.9 MiB |
| Before, slowest cold health request in one trial |   802 ms |  1,765 ms |  1,625 ms |
| After, slowest cold health request               |   3.4 ms |    2.9 ms |    1.9 ms |
| First peer connected                             |   3.28 s |    4.09 s |    3.88 s |
| Second fresh peer connected                      |   2.35 s |    2.49 s |    2.30 s |

An isolated helper now builds and verifies the archive. Home passes the
cached file directly to SSH. Simultaneous requests share preparation.
The last cancellation stops the helper. Compression still costs CPU
and memory in that helper. The process high-water mark reported during isolated native linking was
about 1.1 GiB including helper work. The test omits network delay and SSH
encryption. At an effective 100 Mbps, the additional 69.9 MiB for Native
would add about 5.9 seconds per transfer.

## Linking while 100 agents reply

Three more rounds per build started a cold link concurrently with the
first timed wave of 100 mixed-role agents. The same agents remained alive
for the second link. The health probe runs throughout the link, so it
includes the time Home spends processing replies.

| Cold link under load               | Portable |   Core | Native |
| ---------------------------------- | -------: | -----: | -----: |
| Turns/s                            |    118.4 |  144.9 |  144.0 |
| 95th percentile completion         |   803 ms | 658 ms | 655 ms |
| Slowest health request during link |   275 ms | 215 ms | 228 ms |
| First peer connected               |   4.86 s | 4.81 s | 4.70 s |
| Second fresh peer connected        |   2.29 s | 2.35 s | 2.41 s |

The native build's median throughput was 2.4% lower than in the separate
100-agent run without linking. Three rounds are insufficient to attribute
that small difference to the link itself. A busy daemon can still delay
a health request for hundreds of milliseconds. No post-fix trial logged a
main-thread stall over one second.

## Validation and reproduction

The mixed run used build `0.0.19+0a87d064d293-dirty`, the board run
`0.0.19+589a2d1504a2-dirty` and the two final link tests
`0.0.19+dde159e40138-dirty`. The original diagnostic binaries used
`0.0.19+015d5fadbc36-dirty`. Tests and benchmark changes also change
the working tree digest. The final SSH adapter redirects a local file
into SSH without changing the public toolkit SDK.

The compiled integration test adds a linked role outside the code folder,
edits a sibling import, retargets the link and removes it while the daemon stays running.
The loader preserves the logical entry name and switches to live code
if the native build has no matching entry.

## Reading the measurements

The local stand-ins reply immediately and make no paid model calls.
Each starts with one warmup turn, then replies once in each of four
synchronized waves. The harness validates all replies and live process
IDs. Turn latency now uses each agent's millisecond timestamp for the
recorded end of its turn relative to wave submission on the same host.
Roster polling only gates the next wave and can affect throughput.
Earlier p95 measurements in the [original report](backend-benchmark.md)
used the time the roster poll observed completion.

Health probes run one at a time with 20 ms between requests. Each health
row is the median of per-trial maxima. Peak RSS is the process high-water
mark reported by Bun. Summed RSS can count shared memory multiple times.
CPU time includes setup, work, checks and shutdown. These are small
samples on a shared development machine, so small differences between
Core and Native are inconclusive.

```sh
bun run bench:backend 6 100 --mixed
bun run bench:backend 3 129 --boards
bun run bench:backend 3 100 --cold
bun run bench:backend 3 100 --mixed --cold
```

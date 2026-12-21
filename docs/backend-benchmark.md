# Backend benchmark

See the [review follow-up](backend-review.md) for mixed roles, inherited settings, 129 distinct boards, cold links and per-turn timestamps. The measurements below predate those changes.

## Is Bun compilation worth shipping after the stall fix?

**Keep native compilation for desktop and busy linked machines.** The
compiled core delivered 21.7% more turns per second than Portable. Compiling
the bundled roles and toolkits as well delivered 19.5% more than Portable.
Both beat Portable on throughput in all 12 rounds. All three ran without
a main-thread stall warning. The earlier 15.5× improvement came from fixing
repeated work inside the daemon.

### 100 concurrent agents, 12 rounds per build

Medians from the [36 individual trials](backend-100-agents.csv), build
`0.0.19+71d67cb3fff2-dirty`. Portable bundles JavaScript with Bun. Core compiles
the daemon and loads roles and toolkits from disk. Native also compiles
the bundled roles and toolkits, with live loading available after edits.

| Metric                                    |  Portable |      Core |    Native |
| ----------------------------------------- | --------: | --------: | --------: |
| Daemon ready                              |    205 ms |    105 ms |     54 ms |
| Start 100 agents and finish first wave    |    2.27 s |    1.49 s |    1.46 s |
| Completed turns/s                         |     190.4 |     231.7 |     227.5 |
| 95th percentile completion                |    535 ms |    447 ms |    455 ms |
| Slowest health request during setup       |    345 ms |    126 ms |    147 ms |
| Slowest health request during timed waves |    210 ms |    175 ms |    179 ms |
| CPU time per trial                        |   11.09 s |    9.22 s |    9.15 s |
| Peak process RSS                          |   502 MiB |   374 MiB |   298 MiB |
| Sum of 201 processes' RSS after work      | 8,037 MiB | 6,298 MiB | 6,285 MiB |
| Setup plus four timed waves               |    4.30 s |    3.22 s |    3.28 s |
| Daemon executable                         | 147.1 MiB | 151.0 MiB | 155.8 MiB |
| Compressed peer archive                   |  71.0 MiB | 138.8 MiB | 140.8 MiB |

### The shipping decision

- **Desktop.** Core already ships with the CLI. Native cut median time to
  ready by 51 ms and peak process RSS by 76 MiB compared with Core.
  Core had a 1.8% throughput edge and won nine of twelve rounds. Total
  process-tree RSS was within 0.3%. Prefer Native for startup and peak
  memory. There is no evidence of a throughput gain from compiling the
  roles and toolkits.
- **Linked machines.** The step from Portable to Core adds 67.8 MiB to the
  archive. The step from Core to Native adds only 2.0 MiB. With a single
  default for high-concurrency peers, choose Native. Portable remains a
  reasonable option for short-lived peers on slow links.
- **Transfer cost.** The extra 69.9 MiB takes about 5.9 seconds per transfer
  at an effective 100 Mbps, or 0.59 seconds at 1 Gbps. Native saved 1.02
  seconds per fresh 500-turn workload versus Portable. At 100 Mbps it would
  take about six repetitions of that entire workload to repay one transfer.
  This illustration assumes the same build stays installed. A running
  daemon saves about 0.34 seconds per 400 timed turns without repeating
  setup. Actual link speeds and caching determine the cost.

### How the comparison works

Run `bun run bench:backend 12 100` with Bun 1.5.0. All three builds include
the stall fix and use the same source tree. Each of the six possible
orders ran twice. Each trial started a fresh Home daemon on the Apple
M4 Max with 48 GiB of memory, launched 100 local stand-ins with their
100 MCP helpers, and verified all 500 replies and the agent process IDs.
The first wave was a warmup. The four timed waves account for 14,400
measured turns across 36 trials.

The setup clock starts after Home is configured and ends after the first
100 replies. The 95th percentile measures the time from submitting each
wave to observing completion. The health rows show the median of each
trial's slowest loopback request. Peak process RSS is a high-water mark
for a single process. The tree snapshot includes all 201 processes and
may count shared pages repeatedly.

The executable sizes are for the daemon alone. The archive sizes include
the code folder. Core and Native each need a copy of the portable runtime
for SDK checks and toolkit tests. These are local macOS arm64 packages
before distribution signing. Compression and network transfer are outside
the timed runs. The peer installer checks the archive digest and skips
transferring a matching build. The desktop already includes the CLI.

This tests daemon capacity with immediate local replies. SSH, model
latency, long tools and repository builds can all change the benefit
people see. For the earlier stall diagnosis and the original compilation
measurements, see the sections below.

## Main-thread stalls with 100 agents

The optimized native daemon completed **15.5 times as many turns per second**.
Starting 100 agents and getting their first replies took **1.38 seconds**,
down from 11.63 seconds. The workload uses local stand-ins, so these
figures measure how much work Tend can do when replies arrive immediately.
Real model response times will still depend on the provider and the work.

### Before and after the fix

Medians of three runs per build on an Apple M4 Max with 48 GiB of memory,
macOS arm64 and Bun 1.5.0. Both columns use the fully native daemon and
the same instrumented agent workload. Each run had 100 warmup turns
followed by 400 timed turns. The harness checked every reply and verified
that the same 100 agents were still running. See the [raw trials](backend-stalls.csv).

| Metric                                    |    Before |     After |        Change |
| ----------------------------------------- | --------: | --------: | ------------: |
| Start agents and complete first wave      |   11.63 s |    1.38 s | 88% less time |
| Slowest health request during setup       |  2,026 ms |    109 ms |     95% lower |
| Slowest health request during timed waves |  3,444 ms |    176 ms |     95% lower |
| Completed turns/s                         |     14.59 |    225.73 |         15.5× |
| 95th percentile completion                |  6,917 ms |    446 ms |     94% lower |
| CPU time per trial                        |   45.87 s |    8.14 s |     82% lower |
| Peak process RSS                          |   300 MiB |   284 MiB |      5% lower |
| Sum of 201 processes' RSS after work      | 6,059 MiB | 6,123 MiB |     1% higher |

The health probe issues one request at a time to `/v1/health` over the
daemon's Unix socket, waiting 20 ms after each response. The table gives
the median of each run's maximum. The worst individual setup request
after the fix took 113 ms in this comparison. These times include socket queueing and client
scheduling. A timer inside the daemon separately measured event-loop gaps.

The direct trials used saved native builds from the same worktree before
and after the optimization. Both started from the build directory with
the same test harness. Timing started after the daemon and program
configuration were ready. All three after runs exceeded 220 turns/s.
No before run reached 15.

The earlier three-round comparison separately unpacked the native peer archive and
ran it alongside the portable and core variants in rotating order. Its
native build reached 219.1 turns/s with 1.52 s setup time. Peak process
RSS was 333 MiB in that run, 11% above the original direct baseline.
Memory varied enough across these small samples on a shared development
Mac that the results support no clear memory gain. The CSV labels the two
series `direct` and `comparison`.

### Where the time went

Bun CPU profiles of the **source daemon** showed two paths dominating
a 2.47-second timer gap. Parsing unchanged board notes accounted for 38.5%
of samples, and rebuilding the tools, skills and listeners held by a role
accounted for 32.0%. Each program update woke watchers that walked
the entire roster. Two watchers also refreshed the same board sources.
A stream of simultaneous replies kept that synchronous work running
long enough to delay timers and socket requests.

The fix consumes each current roster snapshot once, including changes
that arrived before the watcher woke. Changes made while handling that
snapshot still schedule another pass. One pass now reconciles the
listeners and board subscriptions. It reuses parsed note text, starter
boards, source bindings and default role tools. It indexes the paths of
written listeners once per key list and reads their current values from
the latest document. Garden settings, edited code, live readings and
current agent state still take effect.

| Profile observation                             |           Before |      After |
| ----------------------------------------------- | ---------------: | ---------: |
| Samples in note parsing or role tool resolution | 29,653 of 42,788 | 3 of 3,237 |
| Longest gap between 20 ms timer callbacks       |         3,971 ms |     791 ms |
| Gaps over one second                            |               22 |          0 |

These are individual diagnostic runs with sampling overhead. The first
recording preceded the addition of the external health probe. The native
timings above are from separate runs without CPU profiling. Process
launch and roster work can still cause shorter pauses under a burst.

### Initial three-round comparison after the fix

The full rerun used three rounds with 100 agents and twelve rounds for
the single-agent, linked RPC and relay tests. The portable and core builds
also include the fix. The large throughput gain comes from the reduced
work per update. Compiling the bundled modules alone had little effect
on 100-agent throughput.

| Metric                                 | Portable |   Core | Native |
| -------------------------------------- | -------: | -----: | -----: |
| 100 agents, turns/s                    |    182.5 |  224.3 |  219.1 |
| 100 agents, setup and first wave       |   2.52 s | 1.53 s | 1.52 s |
| 100 agents, 95th percentile completion |   560 ms | 454 ms | 464 ms |
| One agent, turns/s                     |    381.9 |  533.2 |  567.4 |
| Linked daemon ready                    |   210 ms | 102 ms |  52 ms |
| Authenticated RPCs/s                   |   30,826 | 32,885 | 34,019 |
| Relay echoes/s                         |   19,978 |      — | 20,158 |

## Original compilation comparison before the fix

Apple M4 Max, 48 GiB, macOS arm64, Bun 1.5.0, working tree based on
`59d2285c`. These are medians from [the individual trials](backend-benchmark.csv).
Portable and Core reproduce the v0.0.19 peer and desktop compilation
choices, respectively. All variants use the same source within each comparison.

### 100 agents

Three rounds per build, with 400 measured turns per round. Every run
completed all replies with the same 100 agent processes.

| Metric                               |  Portable |      Core |    Native |
| ------------------------------------ | --------: | --------: | --------: |
| Completed turns/s                    |     11.96 |     15.74 |     14.90 |
| 95th percentile completion           |    8.49 s |    6.65 s |    6.78 s |
| Start agents and complete first wave |   14.45 s |   11.71 s |   11.55 s |
| CPU time per trial                   |   55.94 s |   44.77 s |   46.73 s |
| Peak process RSS                     |   499 MiB |   391 MiB |   351 MiB |
| Sum of 201 processes' RSS after work | 8,002 MiB | 6,357 MiB | 6,376 MiB |

The native build completed 24.6% more turns per second than the portable
build. Relative to Core, it completed 5.3% fewer turns per second and
used 4.4% more CPU time. Its peak process RSS dropped 10%. The process
tree totals were essentially unchanged from Core. These samples support
compiling the daemon for peers. They show no throughput benefit from
compiling the bundled modules on top of the native desktop daemon.

The daemon logged main-thread stalls during the initial burst on every
build. Native stalls lasted 1.33–1.62 seconds. Profiling the work done
when many agents start together is the next place to look for a latency
improvement.

### Everyday workloads

Twelve rounds per build. For the RPC and relay workloads the harness
discards an additional warmup process per variant.

| Metric                                | Portable |     Core |   Native |
| ------------------------------------- | -------: | -------: | -------: |
| Linked daemon ready                   | 214.7 ms | 105.6 ms |  54.4 ms |
| Authenticated RPCs/s                  |   16,414 |   20,845 |   21,081 |
| RPC trial CPU time                    |   578 ms |   303 ms |   213 ms |
| RPC trial peak process RSS            |  196 MiB |  131 MiB |   77 MiB |
| One agent, turns/s                    |    162.3 |    321.8 |    319.9 |
| One agent, first wave including setup |   351 ms |   260 ms |   291 ms |
| One agent, 95th percentile completion |  7.34 ms |  3.65 ms |  3.72 ms |
| One agent, trial CPU time             |   642 ms |   325 ms |   245 ms |
| One agent, peak process RSS           |  206 MiB |  133 MiB |   79 MiB |
| Relay ready                           |  16.9 ms |        — |  13.2 ms |
| Relay echoes/s                        |   19,304 |        — |   19,360 |
| Relay trial CPU time                  |   129 ms |        — |   110 ms |
| Relay peak process RSS                | 43.3 MiB |        — | 36.8 MiB |

Compiling the bundled modules cut linked-mode startup from 106 ms to
54 ms relative to Core. One-agent throughput was within 1% of Core.
The relay used about 15% less CPU time and peak memory in the short
trial. Its 0.3% throughput difference is too small to claim a speedup.

The Mac peer download increased from 71.0 to 140.8 MiB compressed.
It now includes the native program and the CLI needed for local checks.
The existing desktop already carried both. This tradeoff matters most
on slow connections or when updating many machines.

These measurements were taken on a shared development Mac. Some checks
ran in parallel with the stress test. We measured the 100-agent workload
in Home mode, where Tend can start agents directly. It compares builds
under the same load without introducing SSH or a second daemon. The
linked-mode RPC test separately covers the peer startup and request path.

## Reproduce the comparison

Run from the repository root with Bun 1.5.0, Git, Rust and the locked
dependencies installed. The first argument is the number of rounds and
the second is the number of concurrent agents. Each round runs every
variant in a fresh process. The starting variant rotates each round, and the daemon order reverses after every three rounds.

```sh
bun install --frozen-lockfile
bun run bench:backend 12 1
bun run bench:backend 3 100
```

To collect a CPU profile and a 20 ms timer report for one source run, use
`bun run bench:backend --profile 100`. The command prints the path to
the CPU profile under `.cache/tend/profiles`. Open it in a CPU profile
viewer to inspect the call stacks during a long gap.

The 100-agent run starts a daemon, 100 local stand-ins and 100 MCP helpers.
Allow several minutes and enough memory to run all 201 processes at once.
The benchmark uses a temporary home, ephemeral credentials, local sockets
and loopback WebSockets. It leaves the installed app and its data alone.

| Variant  | Daemon                                                              | Bundled roles and toolkits   |
| -------- | ------------------------------------------------------------------- | ---------------------------- |
| Portable | Minified JavaScript bundled with Bun, as shipped to peers in 0.0.19 | Loaded from disk             |
| Core     | Native daemon, as on desktop in 0.0.19                              | Loaded from disk             |
| Native   | Native daemon unpacked from the new peer archive                    | Compiled into the executable |

The benchmark rebuilds all three variants from the same checkout. The
baseline builds reproduce the earlier compilation choices. The relay
has two variants, the portable runtime loading the relay from source
and the native executable running its relay command.

## How to read the results

- **Startup** runs from process launch to the ready line. The linked
  daemon starts with a machine ID and a link credential supplied on stdin.
  Each trial gets a new data folder. Filesystem caches may be warm.
- **RPC throughput** measures 2,000 sequential authenticated
  `roles.words` requests over the linked daemon's Unix socket after 250
  warmups. Each response must include the Builder's push tool. This
  isolates backend work from SSH and network latency.
- **Relay throughput** measures 4,096 sequential 1,040-byte echoes after
  512 warmups. A real route claim, a phone pipe, binary framing, sequence
  checks and flow-control acknowledgements exercise both directions.
  Claim setup is outside the timed loop. End-to-end phone encryption and
  network latency are outside this test.
- **Agent turns** use the real daemon and Tend's Claude Code stand-in.
  Each agent gets a warmup message, then four synchronized waves of
  messages. Timing starts when a wave is submitted. One roster poll
  tracks all completions, with 1 ms between polls for one agent and
  10 ms for 100. The benchmark checks all replies in the transcripts
  and verifies that every agent process stayed alive. The 95th percentile
  measures time to observe completion from the start of a wave. With only
  four timed turns in each single-agent run, its value is the slowest turn.
- **Resources** come from Bun's child process resource usage after clean
  shutdown. CPU time covers setup, warmups, work, validation and shutdown.
  Peak resident memory reports the process high-water mark. A separate snapshot sums resident memory across the
  process tree after the last wave. Shared pages can count many times.
- **Hot reload** runs separately. The check edits a temporary copy of a
  toolkit and a role, observes the new tool through the authenticated
  RPC, restores the files and checks that the tool disappears.

The benchmark prints the raw samples and medians. Timing is sensitive to
other work on the machine. Treat small differences as inconclusive,
especially with three rounds. Stand-ins produce local replies and exercise
the backend's scheduling, persistence and process management. They do
not model provider latency, token generation, repository builds or
long-running tool calls.

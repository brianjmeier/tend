# Linking four Linux peers while 100 agents reply

**Four fresh peers now share one download.** Each of the nine controls
fetched the same archive four times. Each of the nine final trials fetched
it once. A fifth fresh peer used the cache in every trial. The median time
to connect all four fell by 58–59% across the three builds.

## Which package to ship

For a busy Home, ship a compiled daemon. Core handled 16.4% more turns
per second than Portable and Native handled 15.3% more. The extra
compilation of bundled roles and toolkits in Native showed no clear
throughput benefit over Core. The final medians differ by less than 1%
and their order reversed between the interim and final runs.

| 100 agents                   | Portable |      Core |    Native |
| ---------------------------- | -------: | --------: | --------: |
| Linux archive                | 78.1 MiB | 153.2 MiB | 155.3 MiB |
| Four cold links              |   6.72 s |    7.97 s |    8.01 s |
| Fifth peer with a warm cache |   6.33 s |    6.09 s |    6.56 s |
| Turns/s                      |    113.5 |     132.1 |     130.8 |
| Turn completion p95          |   848 ms |    720 ms |    753 ms |
| Peak sampled Home RSS        |  530 MiB |   379 MiB |   356 MiB |

Portable bundles JavaScript. Core compiles the daemon. Native also
compiles the shipped roles and toolkits, with disk fallback for edits.
The table reports medians of three final trials per build.

For Linux peers the transfer cost matters. Native took 1.29 seconds
longer than Portable to connect four fresh peers on this local network.
Each Native transfer adds 77.2 MiB over Portable, or about 6.5 extra
seconds at an effective 100 Mbps. Four peers still need four SSH transfers.
This workload measures agents on Home. It cannot tell us how much faster
agents would run on a Linux peer.

## What changed in linking

Previously Home fetched, buffered and hashed the same archive separately
for each simultaneous link. Even a warm hit moved archive bytes through
Home. A helper now streams one download into a private file, checks both
size and SHA-256 and publishes it by rename. Waiting links share that work.
Each SSH process reads from the verified file. Cancelling one link leaves
the helper running for the other waiters.

The table compares pre-fix and final medians for each build. Lower times
and memory are better. More turns per second is better.

| 100 agents                   |            Portable |                Core |              Native |
| ---------------------------- | ------------------: | ------------------: | ------------------: |
| Four cold links              |    16.50 s → 6.72 s |    18.98 s → 7.97 s |    19.32 s → 8.01 s |
| Reduction                    |               59.3% |               58.0% |               58.6% |
| Fifth peer with a warm cache |    14.26 s → 6.33 s |    19.76 s → 6.09 s |    18.42 s → 6.56 s |
| Reduction                    |               55.6% |               69.2% |               64.4% |
| Peak sampled Home RSS        | 1,485 MiB → 530 MiB | 2,695 MiB → 379 MiB | 2,927 MiB → 356 MiB |
| Reduction                    |               64.3% |               85.9% |               87.8% |
| Agent turns/s                |        98.9 → 113.5 |       119.4 → 132.1 |       134.4 → 130.8 |
| Slowest cold health request  |     366 ms → 305 ms |     260 ms → 242 ms |     290 ms → 251 ms |
| Slowest warm health request  |     351 ms → 308 ms |     366 ms → 257 ms |     279 ms → 264 ms |

For each build, every final trial beat every control on both link times
and sampled Home memory. The effect on agent throughput was mixed.
Native finished 2.6% fewer turns per second than its control and p95
rose from 718 to 753 ms. The shorter links also produced shorter timed
workloads. Three trials per build cannot isolate a small throughput change.

The [individual trials](backend-cross.csv) cover three rounds of each build
at each stage. The order rotated each round so each build ran first,
second and third. The first round of controls ran before the initial
fixes. Two more used those same saved binaries after the first nine
post-fix runs. The final nine used fresh builds after the adversarial
review. All variants within a stage share a build identifier.

| CSV stage | Build                       | Coverage                                                                         |
| --------- | --------------------------- | -------------------------------------------------------------------------------- |
| before    | `0.0.19+c507811acd97-dirty` | Original linking and loader                                                      |
| interim   | `0.0.19+a641390f0240-dirty` | Shared downloads and initial cache and loader fixes                              |
| final     | `0.0.19+158f15f295cf-dirty` | Adds custom code folder support and watches linked and initially missing imports |

The harness checked 39,900 timed turns in the controls, 16,000 in the
interim trials and 16,200 in the final trials. The interim cold-link
medians were 6.83 s, 7.76 s and 7.86 s for Portable, Core and Native.

## What the test measures

Linked machines now download a released archive themselves, and the desktop
sends it only when that fails. The containers here do not trust the test's
certificate, so the test still measures the desktop's download and upload.

Each trial starts a fresh macOS ARM64 Home, 100 persistent local agent
stand-ins and their MCP helpers. The [mixed role configuration](backend-review.md)
assigns 34 Agents, 33 Readers and 33 Reviewers. The harness checks roles,
inherited settings, live process IDs and completed replies. No model API
is involved. After one warmup turn per agent, synchronized waves of 100
turns continue until the last link finishes. Throughput includes the
completion of the final wave. The p95 uses individual turn-end timestamps
relative to wave submission.

The first timed wave starts alongside one settings write requesting four
fresh Linux ARM64 peers. Home fetches an archive over loopback HTTPS.
Each peer runs its own OpenSSH server in a separate Docker container
with a pinned host key. Every peer receives a full archive over SSH,
verifies its SHA-256, unpacks it and launches its own daemon. The clock
stops when all four report the expected build, connected and steady.
The second measurement adds a fifth fresh peer while the four stay
configured. This tests the Home cache and still pays for the fifth SSH
transfer. The harness checks all five installed digest markers. The
first control round recorded when each peer reached steady state.
The other rounds required all peers steady in the same poll.

The link and agent monitors each run a serial health probe with 20 ms
between requests. This report uses the link monitor. Reported maxima
are medians of per-trial maxima. Sampled RSS uses `ps` on Home about
every 150 ms during both link phases. It can miss brief spikes and
excludes helpers, agents and containers. All workloads share the same
Apple M4 Max with 48 GiB. Network contention, WAN latency and model
inference can change the trade-off.

## Reproduction

Use Apple Silicon macOS with Docker configured for Linux ARM64, OpenSSH,
OpenSSL and Bun 1.5.0. From the checkout run the following command.

```sh
bun run bench cross 3 100
```

The command builds all three variants on both platforms. It uses a
Linux Bun image matching the host version by default. To use a local
Linux ARM64 Bun executable, set `TEND_BENCH_LINUX_BUN` to its absolute
path. The recorded trials used the latter option. The fixture creates
disposable SSH keys, a local TLS certificate, temporary homes and
containers with ports bound to loopback. A run fails if a fixed build
requests the archive more than once or any peer has the wrong digest.

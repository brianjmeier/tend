# Synthetic streaming measurement

Runtime: Bun 1.4.2, darwin/arm64. One local run, synthetic fixtures only.

These are completed-object availability times in an in-process encode/decode loop, not browser paint or iPad measurements. Timings exclude fixture creation and initial page projection unless stated.

| Fixture | Mode | Raw bytes | Framed bytes | Encode ms | Decode ms | Complete ms |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| compressible-history-whole | identity | 5,634,927 | 7,526,866 | 57.10 | 26.95 | 84.31 |
| compressible-history-recent-page | identity | 22,771 | 30,764 | 0.24 | 0.50 | 0.75 |
| compressible-history-whole | adaptive-gzip | 5,634,927 | 79,066 | 62.28 | 12.14 | 74.58 |
| compressible-history-recent-page | adaptive-gzip | 22,771 | 2,068 | 0.32 | 0.13 | 0.47 |
| random-history-whole | identity | 5,759,429 | 7,693,180 | 57.97 | 27.53 | 85.64 |
| random-history-recent-page | identity | 23,039 | 31,120 | 0.24 | 0.15 | 0.40 |
| random-history-whole | adaptive-gzip | 5,759,429 | 6,280,432 | 150.76 | 44.34 | 195.27 |
| random-history-recent-page | adaptive-gzip | 23,039 | 20,840 | 0.68 | 0.36 | 1.06 |
| compressible-board | identity | 6,291,652 | 8,404,211 | 58.83 | 24.82 | 83.84 |
| compressible-board | adaptive-gzip | 6,291,652 | 75,423 | 62.78 | 6.07 | 69.01 |
| random-board | identity | 6,431,464 | 8,590,938 | 60.31 | 31.21 | 91.69 |
| random-board | adaptive-gzip | 6,431,464 | 7,041,926 | 166.20 | 50.16 | 216.59 |

## Page projection

- compressible-history: 5,634,927 source bytes → 22,771 page bytes, 20 entries. Cold projection 6.83 ms; unchanged-source projection 0.05 ms.
- random-history: 5,759,429 source bytes → 23,039 page bytes, 20 entries. Cold projection 7.67 ms; unchanged-source projection 0.06 ms.

## Limits and interpretation

- Every delivered record remained at most 87,537 bytes; transfers used 64 KiB raw blocks. Decode reservations equaled each object’s raw byte length and returned to zero on completion/cancel in unit tests. Separate encoder and decoder raw-buffer reservations each cap at 64 MiB across concurrent consumers/producers.
- Identity framing expands bytes by approximately 34% because of base64. Adaptive gzip compares complete block frames and preserves identity when gzip would grow them. Random ASCII remains somewhat compressible; the growing-codec test separately proves identity fallback.
- Large-body entries use explicit previews/references, so page timings do not represent full-content expansion.
- RSS samples span the entire shared benchmark process with fixture/string/result retention and garbage collection. They cannot establish a per-transfer peak memory claim; raw results expose them only as sampled process measurements.
- During random board encoding, a 1 ms timer collected 99 samples with a maximum scheduling gap of 20.90 ms. Fixture generation precedes sampling. This includes synchronous serialization and is not a transport/control latency guarantee. A daemon runtime event-loop yield before every compression job prevents promise-only codecs from starving control callbacks across a whole transfer.

## Raw block comparison

| Raw block bytes | Fixture | Framed block bytes (1 MiB source) | Gzip/base64 ms |
| ---: | --- | ---: | ---: |
| 65,536 | compressible | 12,422 | 0.45 |
| 65,536 | random-ascii | 1,151,722 | 10.02 |
| 131,072 | compressible | 10,280 | 0.37 |
| 131,072 | random-ascii | 1,150,356 | 10.76 |
| 262,144 | compressible | 9,204 | 1.21 |
| 262,144 | random-ascii | 1,149,820 | 11.23 |

The 128/256 KiB alternatives compare compression overhead only. Their incompressible base64 records would violate the chosen 128 KiB outer-record bound, so this run retains 64 KiB blocks. True device paint, scroll retention, reconnect UI time, mobile memory and sealed gateway scheduling still require separate integrated measurements.

Reproduce with `bun run tooling/benchmarks/streaming.ts`; raw metrics are in `benchmark.json`.

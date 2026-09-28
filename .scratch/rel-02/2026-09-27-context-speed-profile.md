# REL-02 — context shard profile, 2026-09-27

Profiled the four context suites identified as the largest context-related files
in the 2026-09-16 audit, at isolated clone head `d90cedad4c000d477071e41495f715c03551d56c`.
The clone's `bun.lock` byte-matches `/private/tmp/tend-cs09-reconnect/bun.lock`.
For the run only, `node_modules` was symlinked to that checkout's existing tree;
the symlink was removed afterward. No packages were installed.

Command:

```sh
bun test --reporter=junit --reporter-outfile=/private/tmp/rel02-context-top-before.xml \
  apps/daemon/src/contexts/context-hosting.test.ts \
  apps/daemon/src/contexts/context-source-journal.test.ts \
  apps/daemon/src/contexts/context-source-generation.test.ts \
  apps/daemon/src/contexts/context-load.test.ts
```

Bun 1.4.2, four files ran sequentially in one process. Wall time was 483.85 s;
JUnit test time was 483.6 s across 357 tests (353 pass, 4 fail).

| File | Tests | JUnit seconds | Failures |
|---|---:|---:|---:|
| `context-hosting.test.ts` | 170 | 244.0 | 1 |
| `context-source-generation.test.ts` | 69 | 117.7 | 0 |
| `context-load.test.ts` | 49 | 61.9 | 3 |
| `context-source-journal.test.ts` | 69 | 59.9 | 0 |

The expensive paths exercise distinct controller/view builds, captured-source
rebuild and recovery, durable state writes, and real temporary directory
publication/exchange. Individual representative journal recovery cases take
roughly 0.6–2.4 s; source-generation/replacement cases roughly 1–3.3 s; and the
hosting walking-skeleton reload/reconcile cases commonly 0.6–4.5 s. The one
5-second test timeout occurred in `successful view history is bounded while
the newest immutable href stays served` at 5.24 s. JUnit shows no single
repeated setup shared by these distinct cases that can be removed without
changing their coverage. The stylesheet builder already has a content-keyed
cache. No code change is justified by this run.

Three `context-load` failures reached daemon socket creation and got `EPERM`
from the sandbox. The hosting history assertion followed its timeout and should
be rerun on an authorized, otherwise idle host before treating it as a product
failure. Thus this is useful timing evidence, not a clean correctness pass.

The remaining contexts files were not profiled in this run. No change or test
was committed; this report records the measured four-file slice. A full
contexts-shard and before/after comparison remain necessary to claim an
end-to-end improvement.

# Whole-branch checks — run 05, 2026-10-04

Verdict: **not ready to ship**. This is executed lead evidence, not an independent review or a passing delivery certificate.

## Commands

Runtime: `/opt/homebrew/bin/bun` 1.4.2; nested commands use `PATH="/opt/homebrew/bin:$PATH"`; `CLAUDECODE` is unset for test reporting.

- `bun run test` → `.cache/rules-engine/closing-all-tests-05.log`
- `bun run check-types && bun run check-deps && bun run build && bun run build:mobile` → `.cache/rules-engine/closing-build-types-05.log`
- `TEND_CHROMIUM="/Users/brianmeier/.agent-browser/browsers/chrome-154.0.8037.92/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing" bun run test:gate` → `.cache/rules-engine/closing-gates-05.log`
- `bun test examples/stations/brian/lib/rules-engine/index.test.ts` together with the now-retired offline Prolog caller test

## Outcomes

| Check | Pass | Fail | Skip | Todo | Result |
| --- | ---: | ---: | ---: | ---: | --- |
| core | 3,685 | 7 | 41 | 18 | failed, 373.2 s |
| stations | 798 | 0 | 0 | 0 | passed |
| machines | 866 | 0 | 96 | 0 | passed |
| UI | 2,951 | 0 | 0 | 0 | passed |
| examples | 3,578 | 0 | 5 | 0 | passed |
| whole ordinary suite | 11,878 | 7 | 142 | 18 | failed, 793 files |
| executable gate | 171 | 5 | 11 | 0 | failed, 12 files |
| pure engine + actual SWI | 23 | 0 | 0 | 0 | passed, 197 assertions |

All three TypeScript projects passed. Architecture boundaries checked 1,138 source modules; runtime ownership checked 188 daemon modules. Both renderer production builds passed, with their ordinary large-chunk warnings unchanged. No native install or configuration update was run.

## Concrete blockers

Six core cases and five executable conversation cases failed with `Private terminal supervisor did not publish its socket` at `private-process.ts:73`. They include ordinary coordination/terminal worlds as well as controlled admission. This is not limited to the lease client and cannot be dismissed based on its focused green proof.

The core missing-release case also failed its setup deadline while awaiting a release in the retained `test-cooperative-lease-Fwb4rb` root. Failed evidence remains; cleanup must not infer authority from a persisted PID.

The sole process/lab owner received the exact logs and repair requirements. Keep deadlines and safety contracts unchanged; re-run the actual failing seam, adjacent behavior, whole suite and gates after the fix and latest-main rebase. The two new main conversation continuation commits have been fetched but are not included in this run.

## Environment limits

The gate's 11 skips include Linux-only remote-daemon cases on macOS and loopback OpenSSH cases because `127.0.0.1:22` refused connection. No SSH server was installed or enabled. Ordinary suite skips and board layout todos remain visible in the logs, not counted as success. Source-local web evidence is not native/sealed/PTY/physical-phone proof.

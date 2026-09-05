# Signed packaged-daemon startup verification

## Failure and approved correction

The compiled daemon uses Bun FFI for retained context-source filesystem custody.
Source Bun and unsigned compiled probes passed, while the Tauri-signed daemon
was killed by macOS before readiness. Crash evidence identified CODESIGNING /
Invalid Page at the first FFI filesystem call. The original signed integrated
bundle reproduces exit 137 / SIGKILL through the verifier below.

Brian approved adding `com.apple.security.cs.allow-unsigned-executable-memory`
on 2026-09-05 after the differential signed probe. The existing
`com.apple.security.cs.allow-jit` remains. This is the existing bundle signing
profile, so the exception applies to the app bundle's signed executables, not
just the daemon. No other entitlement, release mode, installation or configuration
change is included. The daemon still uses the previously reviewed filesystem
custody implementation; no SDK or domain-contract change is introduced here.

## Repeatable post-sign verifier

After creating a Tauri-signed macOS app bundle, run with cached Bun 1.3.5:

```sh
/opt/homebrew/Cellar/bun/1.3.5/bin/bun run tooling/verification/packaged-daemon.ts '/absolute/path/Tend.app'
```

The command verifies the packaged daemon signature and records its hash, then
executes that exact bundle binary with the matching bundled Linux resources.
It creates fresh private canonical contexts/state directories under
`/private/tmp/tend-packaged-daemon-*`, an isolated temporary directory, and a
clean environment with loopback gateway/relay settings. It does not start the
GUI, install anything, or consult daily contexts.

Startup must produce HTTP 200 and a valid ready daemon identity within ten
seconds, with a bounded health body. Success also requires SIGTERM followed by
joined exit zero and drained outputs within six seconds, with no remaining
socket or lock. Exact-child SIGKILL fallback is recorded as failure. Logs are
bounded while pipes continue draining; primary startup failure and cleanup
errors are retained together. Evidence includes launch/process/result JSON and
stdout/stderr logs. Each probe's private directory remains for inspection.

This PR supplies the standalone verifier. It does not change `tauri:build` or
claim automatic enforcement in that command. Automatic preview-build enforcement
is implemented with the separately reviewed isolated preview harness, which is
not included because its current System appearance seed depends on pending UI
changes. No lifecycle fixture is treated as signing evidence.

## Evidence

The final helper passed single Claude cleanup and independent Astra Medium
review. Coordinator lifecycle and existing preview tests passed: 26 tests,
90 assertions, zero failures (`/private/tmp/tend-packaged-gate-final-tests.log`).
Core type checks passed after cleanup. Tests cover readiness, early SIGKILL,
startup timeout, ignored termination, nonzero exit, oversized health and
leftover endpoints using actual child processes.

The isolated candidate is based on merged main `0c609540`. Its fresh debug Tauri
build used the existing cached toolchain and Cargo `--locked --offline`, including
mobile, desktop and sidecar builds. The preview harness was copied solely as
untracked QA tooling with its settings seed changed to Light for main's existing
settings enum. The only product source change was the approved entitlement;
Fable UI and replacement journal changes were not copied.

The actual signed candidate bundle at
`/private/tmp/tend-preview-WkhDMq/Tend Preview.app` passed the final helper.
Its daemon SHA-256 is
`ffce4507958937041ab3da9af173f16d3ea6e2efafde0d6b66173ea2d5871449`.
Evidence: `/private/tmp/tend-packaged-daemon-32hS8V/result.json` — ready health,
exit zero, no signal, no forced kill, no cleanup errors, no endpoints.
All three candidate type projects and 310-module boundaries pass.

A negative run against the prior signed integrated bundle failed before
readiness with SIGKILL, without the verifier forcing that signal:
`/private/tmp/tend-packaged-daemon-4EXD1N/result.json`. A positive run against the
corrected integrated bundle is retained at
`/private/tmp/tend-packaged-daemon-yjdsG0/result.json`. These are supplementary to
the exact candidate proof above.

The full candidate suite passed: 3,212 tests, 66 platform/opt-in skips, zero
failures, 15,653 assertions across 261 files in 429.67 seconds. Log:
`/private/tmp/tend-packaged-candidate-full-tests.log`. The final four-file assembly
passed independent Astra Medium review; QA-only preview tooling and dependencies
are excluded from the published change. This is debug signing/startup evidence,
not release-performance,
native visual, phone/iPad, physical-device or DevBox acceptance. Those remain
tracked under the delivery goal. Installed Tend and daily contexts are untouched.

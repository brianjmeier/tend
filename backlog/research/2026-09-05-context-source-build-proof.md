# CB-02: captured compiler proof

Status: independently reviewed bounded implementation proof; integrated checks pass.
This extends the [source-filesystem proof](2026-09-05-context-source-filesystem-proof.md).
It does not implement publication, an activation journal, identity claims,
authorization, return transport, or a public SDK verb. CB-02 remains open.

The lead's combined run passes 3,122 tests, all type/dependency checks, and
desktop/mobile/standard sidecar builds. Exact counts and remaining gates are in
the integration baseline (larger integration-branch document, excluded from this PR).

## Implemented boundary

`context-source-build.ts` compiles the immutable captured file map through the
existing disposable context build worker. The worker decodes and verifies the
manifest, canonical base64 bytes, byte lengths, file hashes, and source digest
before compiling. Preparation evaluates the resulting controller through the
existing `loadContextBundle` SDK gate and returns its actual `ContextConfig`.

Relative imports resolve only against captured files. Exact paths win;
extensionless and directory-index candidates must identify exactly one file.
Missing, ambiguous, escaping, absolute, and unknown bare imports refuse. The
existing framework module bindings and browser world fence remain in force.
Literal dynamic imports and literal `require` calls use the same map.

Controller and optional view compilation use fixed framework compiler settings.
The compiler creates only fixed package/tsconfig metadata in private scratch;
it never materializes captured modules for disk resolution. View styles consume
captured JS/TS candidates and framework tokens, without scanning shared UI roots
or neighboring files. Ordinary context builds retain their existing path.

Scratch lives inside the request directory owned by the parent runtime. Normal
completion removes compiler scratch; runtime disposal or worker termination
also removes it through the parent owner. Independent review found that a
child-only `finally` could leak scratch after termination; this ownership and
the cancellation regression fix that finding.

## Explicit limits

- Supported source extensions are `.ts`, `.tsx`, `.js`, `.jsx`, `.mjs`, `.cjs`,
  `.json`, and `.jsonc`. Text and asset imports explicitly refuse. Captured
  `package.json` can be imported as JSON data; it does not configure resolution.
- Authored `tsconfig.json` and `jsconfig.json` explicitly refuse. Compiler aliases
  and package exports/import maps are not implemented by this proof.
- This binds compile-time inputs. Trusted controller evaluation and nonliteral
  runtime imports/I/O retain their existing authority; this is not a sandbox.
- The existing worker deadline and byte limits apply. No new loader process,
  dependencies, filesystem publication, or installed Tend configuration changes
  were introduced. Compiled execution was proved on macOS/Bun 1.3.5; Linux
  compiled execution remains unproven here.

## Verification

- Final captured compiler and snapshot tests: **20 passed, 79 assertions**,
  including cancellation after compiler scratch exists, static import refusal,
  actual config evaluation, captured styling, ambient metadata isolation, and
  malformed/tampered captures. Log: `/private/tmp/tend-cb02-build-focused.log`.
- Adjacent ordinary compiler, view, style, and snapshot tests: **53 passed,
  149 assertions**. Log: `/private/tmp/tend-cb02-build-adjacent.log`.
- Core type check passed: `/private/tmp/tend-cb02-build-types.log`.
- Architecture boundaries passed across **313 source modules**:
  `/private/tmp/tend-cb02-build-deps.log`. Owned-path whitespace check passed.
- Rebuilt the actual daemon sidecar entry as a compiled Bun executable and ran
  its existing discovery-worker flag. Captured controller evaluated to
  `compiled-capture`, captured view and 37px CSS built, tampered bytes refused,
  and compiler scratch was removed. Final log:
  `/private/tmp/tend-cb02-compiled-worker.log`.

## Changed paths

- New `apps/daemon/src/contexts/context-source-build.ts` and its test.
- Captured decoder and tests in `context-source-snapshot.ts` and its test.
- Narrow optional captured-input hooks in `context-build.ts`, `context-view.ts`,
  and `context-view-styles.ts`.
- New private request variant in `context-discovery-worker-protocol.ts` and
  dispatch in `context-discovery-worker-entry.ts`.
- This report. Other concurrent changes in these files are lead-owned.

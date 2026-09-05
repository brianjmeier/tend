# Runtime candidate verification

2026-09-05. This record covers the isolated runtime/remote-custody candidate
assembled on verified main `4cb75282`. It does not import the unrelated delivery
baseline or claim its larger source tree's historical results for this candidate.

## Scope and source evidence

The candidate includes EFF-01–03 foundation, reviewed remote-custody portions of
EFF-04, bounded stream cleanup, and required backend suspension/reload repairs.
It excludes frontend configuration application, guidance, CB-02 source capture,
journals and prepared generations. EFF-04–05 remain open.

The neighboring slice reports retain historical counts from their original
source trees. Their single cleanup and independent review results are source
provenance; the assembled candidate has its own required gates.

## Completed candidate checks

- Packaged Bun 1.3.5 full suite: **3,014 passed, 65 skipped, zero failures,
  14,787 assertions**, 251 files, 330.13 seconds.
  `/private/tmp/tend-eff-candidate-full-rerun.log` is the final run.
- Bounded ownership gate: 163 tests, 933 assertions, zero failures across
  runtime, activation, loops, managed work, hosting, remote ownership and merger.
- Core, renderer and example TypeScript checks passed.
- Dependency boundaries passed across 304 production source modules.
- Desktop, mobile-web and standard sidecar builds passed in the lead's gates.
- Staged whitespace check passed.
- Tests used isolated `BRIAN_SETUP_ROOT=/private/tmp/tend-no-private-setup`.

## Gate repairs and independent review

The first full run exposed four template failures from an omitted existing
subprocess build helper and two migration-entry compiler failures. The five-line
helper was restored unchanged; templates passed 7 tests / 417 assertions
(`/private/tmp/tend-eff-candidate-templates-fixed.log`).

The migration cases each passed alone, but the second in-process `Bun.build`
failed with `Unseekable`/`EISDIR` on regular dependency files when run together.
The test now uses Bun's build CLI in a disposable child with the same bundle
options, preserving actual sidecar execution and all assertions. Both cases
passed together: 2 tests / 7 assertions
(`/private/tmp/tend-eff-candidate-migration-isolated-green.log`). The complete
rerun above then passed. No production code or dependency change was required.
The exact reviewed migration-test correction was also copied to the main
checkout after these gates; the assembly otherwise leaves that checkout alone.

Independent Astra review found the production candidate clean and closed its
original documentation-link finding, the restored helper and the migration-test
correction. Constituent implementation slices had their single cleanup pass;
this bounded corrective harness repair did not start another cleanup loop.

## Coverage limits and next action

The opt-in legacy acceptance suite was not enabled for this PR candidate. Native
application/device testing and Linux execution were not run for this candidate.
Desktop/mobile-web builds are build evidence, not native-input or provider proof.
EFF-04–05 remain incomplete. The candidate is ready for the lead's commit/PR
workflow under D-19; this record does not claim a commit, PR, merge or release.

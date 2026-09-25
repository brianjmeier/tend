# WC-18 — Captured source resolves a code module beside settings.json

ID: WC-18
Status: ready-for-human
Type: bug
Priority: high
Created: 2026-09-25
Blocked by: none
Spec: [Workers collaboration](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)

## Problem

Workers imports `./settings` while its source holds both `settings.ts` and
`settings.json`. A normal on-disk build selects the code module, but the
captured source resolver treated the two files as ambiguous. A Worker could
run this source but could not land a replacement; the refusal reached the
Worker after the person's approval. The original replay branch called this
WC-13. Current main already has a completed, unrelated WC-13 for delegate
request replay, so this canonical ticket uses the unused WC-18 ID.

## Outcome

Captured relative imports follow Bun's code-before-JSON resolution order
while keeping source-boundary and genuinely ambiguous-code refusals. A
replacement of the shipped Workers tree can land without editing its imports.

## Acceptance criteria

- [x] A capture holding `settings.ts`, `settings.json`, and an extensionless
      import builds with the code module; a file wins over a folder index.
      A captured `.mts` or `.cts` stem refuses instead of falling through.
      `apps/daemon/src/contexts/context-source-build.test.ts` proves these.
- [x] Missing paths, escaping imports and multiple code modules still refuse;
      the real Workers tree builds captured and on disk with the same station
      identity and settings declarations.
- [x] Local and authenticated remote publication tests replace the shipped
      Workers tree after a one-line README change and return exact receipts.
- [ ] A real signed-in Worker program lands the literal hosted change in the
      daily-driver flow. The recorded credentialed fake-pi Worker session
      proves daemon, CLI and UI integration but not autonomous agent behavior.

## Comments

2026-09-25 — Code and automated acceptance landed in the current-main
replacement of #299. [Before/after evidence](../evidence/2026-09-23-first-run-bugs/wc-13-before-after.txt)
and the [credentialed session receipt](../evidence/2026-09-23-first-run-and-replacement/wc-13-live-land-replacement.txt)
retain the source branch's historical WC-13 filenames. WC-07's literal live
Workers rerun remains a human checkpoint until a real program uses this fix.

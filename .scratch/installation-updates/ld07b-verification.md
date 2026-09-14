# LD-07b daemon cleanup — QA incomplete

Base c61b51a1ad6383197685a2e929186ccb186960bc (merged #186).

Removed plaintext req/abort answerer from daemon relay link; sealed doors still
own application framing, streaming, cancellation and backpressure. Removed relay
base HTML/cookie rewriting from gateway. Machine pairing refusal now uses local
home authority rather than a relay header. Kept root /v1 cookies and LAN/launcher.
Updated root, architecture, mobile connection and first-run guidance accordingly.
No dependencies added or changed in this slice. #186 already owns Wrangler.

Behavior-first gateway checks reproduced old base tag/cookie paths and missing
machine-authority refusal before edits; all replacements now pass. Explicit relay
legacy-control refusal, real sealed roundtrip and late-answer shutdown proof added.

Verification:
- gateway/arm/sealed-line/device-sessions: 78 pass, 474 expectations.
- sealed-line/home-link/machine-link: 28 pass, 134 expectations (overlap above).
- Full relay+phone+machine-link: 244 pass, 9 existing mode skips, 3 failed old
  plaintext sidecar fixtures. The first two have since been migrated to actual
  sealed home connections and pass: 2 tests, 24 expectations, real sidecars.
- Core types, dependency boundaries/runtime ownership and whitespace passed before
  final sidecar fixture migration; final focused checks will be recorded with PR.

## Blocking integration finding — do not merge or close LD-07

The unchanged third phone-home-sidecar test asserts a paired phone reaches an
independently credentialed remote with the Mac absent. It used plaintext /i API
routes removed in #186. createMachineLink accepts no seal key; the machine gateway
intentionally owns no seal; every machine pipe therefore refuses4403. This is a
real missing capability, not permission to remove/skip/weaken the success test.
Independent reviewer A/B confirms it passes pre186 and fails after186. Full source
trace also finds plaintext adoption proof in remote-maintenance-bootstrap-ssh and
no authenticated fingerprint handoff for native machine URL selection.

Coordinator requires Runtime-owned durable machine seal, existing sealed door
ownership and trusted connection handoff, preserving device/relay authority and
no-Mac/no-listener functionality. First two tests use sealed home-authority paths;
third remains unchanged and failing pending that fix. No installed deployment.

No signing, release publication, installed update or physical-device claim.

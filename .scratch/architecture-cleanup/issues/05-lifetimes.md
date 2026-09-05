# Activation, terminal custody and remote ownership

Status: resolved
Owner: root, storage
Type: task

## Acceptance

Implement the corresponding review recommendation; preserve the documented contracts and record verification below.

## Comments

Introduced one context activation owner for handle, loop and managed work; one terminal runtime owner for spawn/commit/retirement and bounded orphan cleanup; one remote-context owner for generation/receipt/persistence. Session policy retains custody and credentials. Context view store contract lives with its feature. Targeted lifecycle and session-host suites pass.

## Answer

Implemented; behavior evidence is recorded above. Full combined verification is in issue 09.

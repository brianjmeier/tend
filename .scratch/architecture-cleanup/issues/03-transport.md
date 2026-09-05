# Upload limits and stream ownership

Status: resolved
Owner: transport
Type: task

## Acceptance

Implement the corresponding review recommendation; preserve the documented contracts and record verification below.

## Comments

Shared answer forwarding now cancels and releases upstream readers on failed head/chunk, late answer and shutdown. Ordinary JSON is bounded at 64 KiB; machine-upload JSON at 16 MiB, supporting the 10 MiB attachment contract through the sealed/native routes. Focused transport tests and native interoperability tests pass.

## Answer

Implemented; behavior evidence is recorded above. Full combined verification is in issue 09.

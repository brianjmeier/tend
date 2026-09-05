# Runtime/feature folders and dependency gates

Status: resolved
Owner: root
Type: task

## Acceptance

Implement the corresponding review recommendation; preserve the documented contracts and record verification below.

## Comments

Moved source into executable apps, shared packages, one native crate, tooling and acceptance roots; tests remain beside features. Migration map records source moves. Updated build, SDK embedding, fixture, native interop, TypeScript and Vite paths. Added check-deps for shared/app and kit/renderer boundaries, native imports and runtime cycles. Fixed discovered cycles via neutral state records, view resolution, session state and relay routes. One manifest and lockfile retained.

## Answer

Implemented; behavior evidence is recorded above. Full combined verification is in issue 09.

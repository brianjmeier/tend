# Domain Docs

Use current source and focused documentation when exploring Tend's domain.

## References by task

- [Architecture](../architecture.md) — runtime ownership, domain concepts, extension points and failure behavior; read the relevant section.
- [Public SDK](../../packages/tend/README.md) — authoring entry points; `packages/tend/src/index.ts` and `catalogue.ts` define the typed surface and its derived tools.
- [Daemon runtime ownership](../daemon-runtime-ownership.md) — lifecycle owners and their mechanical gate.
- [Design system](../design-system.md) — tokens, text voices and copy-owned components.
- [ADRs](../adr/) — decisions relevant to the area being changed.
- [Backlog](../../backlog/README.md) — outstanding work and its acceptance criteria.
- [Authored workflow glossary](../../examples/stations/brian/docs/glossary.md) —
  Brian's station terms, including double: the agent that impersonates the user.

Historical research and plans describe their recorded revision, not a mandatory workflow for current tasks.

## Use current vocabulary

Use the terms in the SDK and architecture: stations own regions and sessions; cards show sessions; draws carry authored data; verbs write through the shared SDK. Workflow meaning belongs to trusted station code, not Tend core.

Describe a new capability explicitly in its ticket and owning interface rather than inventing workflow semantics in shared code.

## Flag ADR conflicts

If a proposal changes an existing contract or relevant ADR, identify the change explicitly:

> _Changes the station-request routing ADR's same-daemon rule because…_

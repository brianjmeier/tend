---
name: theo-processing-versioning
description: ADR-grounded guidance for Theo run creation, checkpoints, fingerprints, semantic invalidation, and versioning-impact review.
allowed-tools: read grep find ls
---

# Theo Processing Versioning

Use this skill when changes may affect processing semantics, run creation, checkpoint reuse, prompt/schema/field-registry outputs, pipeline fingerprints, or versioning impact.

## Core Rules

- ADR-004 defines dual-axis run versioning: input fingerprint and processing fingerprint.
- A run should represent meaningful progress, not a button click.
- Phase-level checkpoints and run-creation gates are related but distinct.
- Semantic changes must be reflected by deterministic invalidation paths: fingerprints, manifests, prompt/schema/field-registry digests, spec versions, or explicit version inputs.
- Tests and comments are useful but are not substitutes for runtime invalidation.

## Critical Anchors

Read current sources as needed:

- `docs/arch/accepted/adr-004-dual-axis-run-versioning.md`
- `docs/arch/domain-glossary.md`
- `.opencode/skills/versioning-impact-analysis/SKILL.md`
- `apps/pred-eng/src/inngest/run-fingerprints.ts`
- `apps/pred-eng/src/inngest/with-checkpoint.ts`
- `apps/pred-eng/src/inngest/checkpoint-utils.ts`
- `apps/pred-eng/src/inngest/upstream-checkpoint-processing-fingerprints.ts`
- `apps/pred-eng/src/inngest/agents/shared/build-progressive-agent-processing-fingerprint.ts`
- Relevant prompt, schema, field-registry, and pipeline tests discovered dynamically.

## Review Questions

- Does this change alter extracted outputs, parsing, prompts, model/tool config, field registries, or checkpointed behavior?
- If yes, what deterministic fingerprint/manifest/spec-version path changes?
- Could old outputs be incorrectly reused after this change?
- Could new runs be skipped when they should be created, or created when nothing meaningful changed?
- Are tests behavioral and tied to runtime invalidation rather than implementation details?

## Stop Conditions

Stop and ask before:

- Treating a semantic-impact change as versioning-neutral without clear evidence.
- Relying on a proposed or stale doc over current code.
- Changing run/checkpoint semantics outside the explicit plan.

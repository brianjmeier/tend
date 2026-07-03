---
name: theo-cci-identity
description: ADR-grounded guidance for Theo domain vocabulary, CCI, stable processing-unit identity, deduplication, and workspace scoping.
allowed-tools: read grep find ls
---

# Theo CCI Identity

Use this skill for domain vocabulary, processing units, CCIs, workspace processing types, deduplication, identity derivation, run labels, and customer identifiers.

## Core Rules

- `docs/arch/domain-glossary.md` is the canonical vocabulary source.
- ADR-002 establishes the glossary as the single source of truth.
- ADR-003 establishes CCI derivation via a harmonization layer and priority chain.
- Internal code should avoid new ambiguous `case`, `matter`, or legacy `GAMM` concepts unless working in legacy areas.
- CCI must be stable, deterministic, auditable, and safe to display in the contexts where it appears.

## Critical Anchors

Read current sources as needed:

- `docs/arch/domain-glossary.md`
- `docs/arch/accepted/adr-002-unified-domain-model.md`
- `docs/arch/accepted/adr-003-canonical-entry-identity.md`
- `docs/cci-configuration-guide.md`
- `packages/cci/**`
- Database schema/migrations for `processing_types`, `workspace_processing_types`, PL/GC processing unit tables, and CCI columns.

## Review Questions

- Does the change preserve unique identity within `(workspace_processing_type_id, canonical_customer_identifier)`?
- Does it derive CCI at the right boundary before pipeline processing?
- Does it avoid leaking sensitive raw labels where anonymization may matter?
- Does it keep dashboard, pred-eng, audit logs, and URLs consistent?
- Does it update glossary/docs if introducing or renaming a domain concept?

## Stop Conditions

Stop and ask before:

- Changing CCI derivation semantics.
- Adding a new product or processing type identity rule.
- Reintroducing legacy GAMM/grouping-area concepts into new code.
- Changing internal vocabulary in a way that conflicts with accepted ADRs.

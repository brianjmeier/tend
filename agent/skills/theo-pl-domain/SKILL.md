---
name: theo-pl-domain
description: Product-domain context for Theo product liability / mass tort workflows. Use when PL legal/product intent matters.
allowed-tools: read grep find ls
---

# Theo PL Domain

Use this skill for product liability, mass tort, MDL, plaintiff/claim workflows, Bellwether, Paraquat, Talc, GLP-1, and PL dashboard or pipeline behavior.

## Product Framing

PL/mass-tort workflows process large volumes of legal and medical documents for litigation matters. The system extracts structured evidence, identifies weak or strong claims, supports case selection/review workflows, and ties outputs back to source documents.

Product intent is not always settled. Ask when a change affects how attorneys interpret case status, plaintiff evidence, selection criteria, prediction outputs, or client-facing terminology.

## Vocabulary

- Internally, prefer `processing unit` for the atomic item being processed.
- In PL, external users may say `case`, `plaintiff`, or `claim`; do not blindly map those terms into internal schema names.
- `workspace` is the internal top-level client engagement/body of work. Avoid adding new `matter` terminology unless working in legacy code/docs.
- `CCI` identifies a processing unit and is central to deduplication and auditability.

## Critical Anchors

Read current sources as needed:

- `docs/arch/domain-glossary.md`
- `docs/arch/accepted/adr-002-unified-domain-model.md`
- `docs/arch/accepted/adr-003-canonical-entry-identity.md`
- `docs/arch/accepted/adr-004-dual-axis-run-versioning.md`
- `docs/cci-configuration-guide.md`
- `docs/bellwether.md` when Bellwether is involved, while checking for legacy terminology drift.
- `apps/dashboard/README.md` for dashboard behavior.
- `apps/pred-eng/README.md` for pipeline behavior.

## Ask-First Triggers

Ask before changing:

- Client-facing labels, stage/status semantics, selection workflows, or spreadsheet/export fields.
- How folder names, CCIs, or processing units are derived or displayed.
- Pipeline prompts/schemas/field registries that affect legal analysis semantics.
- Behavior that could change what counts as a meaningful new run.

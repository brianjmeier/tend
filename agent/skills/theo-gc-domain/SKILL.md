---
name: theo-gc-domain
description: Product-domain context for Theo General Counsel / in-house legal workflows. Use when GC product intent matters.
allowed-tools: read grep find ls
---

# Theo GC Domain

Use this skill for general counsel, in-house legal portfolio analysis, GC dashboard routes, GC processing types, slip-and-fall/ELF/3Step workflows, and GC product behavior.

## Product Framing

GC workflows help in-house legal teams analyze portfolios of cases and legal risk. The same internal domain model must support GC and PL, but external terminology differs.

Product intent is not always settled. Ask when a change affects how legal teams interpret case status, portfolio risk, evidence, prediction outputs, or client-facing terminology.

## Vocabulary

- In GC, external users may naturally say `case`, but internal code should still align with the canonical glossary.
- A GC processing unit is one opposing-counsel case within a portfolio/workspace.
- `workspace`, `processing type`, `workspace processing type`, `processing unit`, `run`, and `CCI` retain their canonical internal meanings.
- Avoid adding PL-specific assumptions to GC flows.

## Critical Anchors

Read current sources as needed:

- `docs/arch/domain-glossary.md`
- `docs/arch/accepted/adr-002-unified-domain-model.md`
- `docs/arch/accepted/adr-003-canonical-entry-identity.md`
- `docs/arch/accepted/adr-004-dual-axis-run-versioning.md`
- `apps/dashboard/README.md`
- Relevant dashboard route/component docs discovered under `apps/dashboard`.
- Relevant GC sync packages discovered under `packages/gc-*`.

## Ask-First Triggers

Ask before changing:

- GC user-facing terminology, portfolio/case semantics, impersonation behavior, or visibility expectations.
- Product/processing-type combinations.
- Any shared domain code that could accidentally impose PL assumptions on GC.
- Exports, audit behavior, or customer-visible status labels.

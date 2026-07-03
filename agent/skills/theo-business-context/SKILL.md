---
name: theo-business-context
description: Orient agents to Theo AI business, product, data sensitivity, startup uncertainty, and domain vocabulary before Theo monorepo work.
allowed-tools: read grep find ls
---

# Theo Business Context

Use this skill for Theo monorepo work, especially product, architecture, security, data, review, and planning tasks.

## Orientation

Theo AI is a startup building AI-powered legal prediction and document processing software. The product helps legal teams process high-volume litigation documents, extract structured case information, surface evidence gaps, and present predictions or case analysis through dashboard experiences.

The company and product are still evolving. Agents should learn and ask constantly instead of pretending the product intent is fixed or obvious.

## Product Areas

- Product Liability / mass tort (`mass-torts`, often PL): plaintiff-side or defense-side litigation document processing at high volume.
- General Counsel (`gc`): in-house legal portfolio and case analysis workflows.
- Dashboard: user-facing Next.js app and public-facing API surface.
- Pred-eng: Hono/Bun/Inngest processing engine for document pipelines, LLM calls, checkpoints, and agentic extraction.
- Gru/Minions: autonomous agent orchestration for Linear/GitHub work.

## Data Sensitivity

Treat customer data as highly sensitive:

- Legal documents, medical records, discovery, plaintiff files, case predictions, audit logs, and user/org data require confidentiality.
- Do not print secrets, credentials, customer documents, or PII in outputs.
- Watch for data leakage through logs, telemetry, LLM prompts/responses, GCS payloads, exports, PR comments, and final answers.
- Models and provider integrations must respect customer confidentiality and no-training expectations.

## Vocabulary Guardrails

- Internal code should use the canonical terms in `docs/arch/domain-glossary.md`.
- Avoid introducing new `case` terminology where `processing unit` is the canonical internal concept.
- Avoid new `matter` terminology where `workspace` is canonical in the current domain model.
- Avoid resurrecting legacy `GAMM` / grouping-area language unless touching legacy code or docs that still use it.

## Critical Anchors

In the active Theo clone, read current sources as needed:

- `AGENTS.md`
- `README.md`
- `docs/system-description-for-soc2.md`
- `docs/arch/README.md`
- `docs/arch/domain-glossary.md`

If source files disagree, ask before changing behavior.

## Ask-First Triggers

Ask before proceeding when work depends on:

- Product/legal meaning that is not explicit in current docs or code.
- Changing customer-visible terminology or workflow behavior.
- Treating proposed ADRs as authoritative.
- Altering data retention, access control, public APIs, model/provider routing, or customer-data handling.

---
name: skill-inventory
description: Route work to the right Pi/Theo skills, identify source anchors, and flag overlapping or stale guidance.
allowed-tools: read grep find ls
---

# Skill Inventory

Use this skill when deciding which skills to load for a task, when multiple skills overlap, or when maintaining the Pi agent system.

## Routing Rules

Start broad, then narrow:

1. Load `theo-business-context` for Theo monorepo work unless the task is purely mechanical.
2. Load `danger-control` for shell commands, permission profiles, blocked commands, cloud/GitHub/Linear mutations, secrets, or customer-data leakage risk.
3. Load product skills when product behavior or legal/domain intent matters:
   - `theo-pl-domain` for plaintiff-side mass tort / product liability work.
   - `theo-gc-domain` for general counsel / in-house portfolio work.
4. Load architecture skills when changing or reviewing domain model behavior:
   - `theo-cci-identity` for vocabulary, processing unit identity, CCI, deduplication, or workspace/processing-type scope.
   - `theo-processing-versioning` for run creation, checkpoints, fingerprints, prompt/schema/field registry semantics, or versioning impact.
   - Check `docs/arch/domain-glossary.md` and ADR impact for product taxonomy, auth routing, RLS/access models, route scopes, or source-of-truth changes even when no specialized skill exists yet.
5. Load workflow skills when changing code:
   - `test-writing`, `tdd-bug-fix`, `tdd-refactor` for tests and behavior locking.
   - `theo-pre-pr` for PR readiness.
   - `pr-tools` / `pr-worktree` for PR status/comments/reviews/worktrees.
   - `agent-browser` for browser/E2E validation.
6. Reuse existing Claude/OpenCode skills when they match the work and have not yet been ported to Pi. Read their `SKILL.md` as source material before adapting guidance.

## Common Theo Skill Sources

Critical anchors to discover from the active Theo clone:

- `AGENTS.md`
- `README.md`
- `docs/system-description-for-soc2.md`
- `docs/arch/README.md`
- `docs/arch/domain-glossary.md`
- `docs/arch/accepted/adr-002-unified-domain-model.md`
- `docs/arch/accepted/adr-003-canonical-entry-identity.md`
- `docs/arch/accepted/adr-004-dual-axis-run-versioning.md`
- `docs/arch/accepted/adr-006-dashboard-as-external-api-surface.md`
- `docs/cci-configuration-guide.md`
- `.opencode/skills/*/SKILL.md`
- `apps/*/README.md`
- `packages/*/README.md`

## Overlap Handling

- If two skills conflict, prefer the more specific skill only after checking current source files.
- If docs, ADRs, and code disagree materially, stop and ask before changing behavior.
- Accepted ADRs are stronger than ordinary docs. Proposed ADRs are active hypotheses; ask before treating them as authoritative.
- Review feedback asking for glossary or ADR coverage is actionable architecture feedback; do not drop it during re-review or PR babysitting.
- If a task reveals a stale skill, mention it in the handoff and suggest an update for the future `agent-maintainer`.

## Output When Used For Routing

Return:

- Skills to load.
- Why each skill applies.
- Critical files/docs to read first.
- Any overlap, conflict, or stale-guidance risk.

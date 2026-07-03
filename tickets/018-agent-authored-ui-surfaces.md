# TICKET-018: Agent-authored declarative UI surfaces (copy agent-native, then tweak)

**Status:** backlog
**Label:** P1
**Area:** contexts
**Depends on:** 001 (shell hosts surfaces); shares the security model with 010
**Relates to:** 002, 008, 009
**Created:** 2026-06-22

## Summary

Let agents author the **presentation** of the app — per-context cards, board
widgets, dashboards, annotations, review summaries — as validated declarative
data, not just context behavior. Today agents shape context *behavior* (the `.mjs`
recipes) but the board UI is hardcoded in `app/main.js`. This extends "the app
builds itself" from behavior to what you see, which is a core Terrarium/Contexts
differentiator ("agents can interact with the UI").

**Approach: start by copying what agent-native Plans already proved, then tweak
to Contexts' constraints.** Do not invent the pattern from scratch — agent-native
has a working, LLM-friendly version of exactly this (a strict block schema an
agent emits, a validator that rejects malformed blocks, an inert renderer). Lift
that, then adapt.

## What to copy from agent-native (the proven pieces)

- The **block-schema + strict validator** pattern: a documented block catalog
  (`get-plan-blocks`) plus a parser that *rejects* unknown/malformed blocks
  before render. The schema is the guardrail; LLMs hit it reliably.
- The **inert-block model**: blocks display data and collect input (e.g.
  `question-form`), but render nothing executable. No shell, no command strings.
- The **UI-as-persisted-files** model: surfaces are source documents agents read
  and write (mirrors "contexts are code that persists"), with local validation
  (`plan local check` is the reference).
- A **reusable block subset** to seed v1: HTML wireframe/`Screen` (surface +
  semantic HTML), `table`, `diagram`, `callout`, `checklist`, `file-tree`,
  `question-form`. Reference shapes: `~/.npm/.../@agent-native/core` block
  catalog; we already have working examples in `tend/plans/tend-backlog/`.

## What to tweak for Contexts (the deltas that make it safe + on-brand)

1. **Two layers, hard boundary.** Context *identity/policy/behavior* (recipes,
   allowed tools, monitors, security) stays LOCKED in the gated recipe/registry
   layer that Rust + Pi own (canonical authority). The agent-authored surface is
   PRESENTATION only and may never express policy. "Set contexts" stay set.
2. **Actions are allowlisted intents, never command strings.** Any actionable
   affordance references a fixed intent id; the Rust backend owns the real
   command and rehydrates session/workspace/transport from trusted state (same
   model as ticket 010). This closes the injection door: a Reviewers/Babysit
   context ingests *other people's* PR content, so an agent-authored "Approve"
   button must never carry an executable action.
3. **Bind to live state, not snapshots.** Dynamic fields reference context/session
   state by id and resolve against the live board; the shell owns truth, so a
   surface can never show a stale "running" for a dead session.
4. **No-build encoding decision.** agent-native uses MDX + a React renderer;
   Contexts is deliberately no-build (`frontendDist ../app`, vendored xterm). The
   spike must decide: vendor a minimal block runtime, OR map the copied schema
   onto a TS **view DSL** that extends the existing `defineBoardSection` /
   `boardSections` seam (rendered by a hand-written vanilla interpreter). Default
   lean: the TS DSL, to fit the settled "make the TS context DSL excellent"
   direction — but copy agent-native first to learn the schema before choosing.
5. **Scope: surfaces, not the shell.** Agent-authored surfaces are cards / panels
   / widgets / annotations embedded in the native interactive shell. The spatial
   canvas pan/zoom, drag-to-move-between-contexts, and the xterm terminal stay
   native (tickets 001/002/017) — a declarative doc cannot be a live PTY or a
   60fps drag layer.

## Context

- Existing seam to extend: contexts already provide `boardSections`, rendered by
  `app/main.js` `renderSections()` and authored via `agent/contexts/define.mjs`
  `defineBoardSection`. This ticket grows that from a fixed widget into an
  agent-authorable view.
- Existing guardrail to reuse: the Rust canonical-authority model already
  rehydrates trusted session/workspace/transport and discards renderer-supplied
  paths — the intent-allowlist for surfaces plugs into the same model (010).
- Reference implementation on disk: the visual plan at
  `tend/plans/tend-backlog/` (plan.mdx + the agent-native CLI) is a live
  example of the copy source — strict blocks, a validator, an inert renderer.

## Acceptance criteria

- [ ] **Spike:** extract agent-native's block schema + validator + reusable block
      subset; document what copies cleanly vs what fights the no-build constraint,
      and recommend MDX-runtime vs TS view-DSL with rationale.
- [ ] Contexts UI-surface **schema v1** defined as an inert subset (seeded from the
      copied blocks), with the policy/presentation boundary explicit.
- [ ] A **validating parser** (rejects unknown/malformed blocks, enforces size /
      node-count caps, fails unknown blocks to an inert placeholder), with
      ratchet-style tests like the rest of the repo.
- [ ] A **renderer** in the no-build app that draws a surface from the schema and
      binds dynamic fields to live board/session state by id.
- [ ] **Intent allowlist:** every actionable affordance maps to a fixed intent id;
      Rust rehydrates authority; no renderer-supplied command strings (extends 010).
- [ ] **Agent authoring path:** a Pi tool / recipe hook to author and edit an
      context's surface document, persisted as a file and hot-reloaded like recipes
      (ties to 009).
- [ ] **Injection test:** a surface authored from hostile monitor content cannot
      trigger any privileged action.
- [ ] **Demo:** one real context (e.g. Reviewers) renders an agent-authored custom
      card bound to live state, with all actions routed through the intent allowlist.

## Notes

- Sequence after/with 001 (the shell that hosts surfaces) and alongside 009
  (agent authoring of contexts — now the view too, not just behavior).
- Keep the copy honest: lift agent-native's *pattern and schema*, not necessarily
  its *format* (MDX) or *renderer* (React). The value is schema + validator +
  fixed interpreter + inert blocks; the encoding is the spike's call.
- This is the architectural bet behind "this app is alive and can build itself."
  The locked policy layer is what keeps it safe; do not let it erode.
- 2026-07-01: schema v1 (descriptors + validator + inert renderer + intent
  allowlist + sanitized HTML elements) shipped. The v2 direction — review-doc
  blocks, anchored feedback, agent-published documents — is locked in
  `docs/review-surfaces-plan.md` and tracked as ticket 022.

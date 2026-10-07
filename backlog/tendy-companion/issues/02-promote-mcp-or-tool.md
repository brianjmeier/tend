# TENDY-02 — Promote MCP or tool to Tend interactively

ID: TENDY-02
Status: needs-triage
Project: [TD-TOOLS — Shared MCP and tool promotion](../projects/shared-tool-promotion/spec.md)
Type: feature
Created: 2026-10-06
Priority: P3 — deferred, not urgent
Spec: [Tendy companion](../spec.md)

## Problem

Claude Code, Codex, OpenCode and Pi can each carry a separate setup and running
instance of a tool. Tend's session-scoped MCP server offers a common place to
serve tools, but it does not yet host upstream MCP servers or portable custom
tools as shared instances.

## Outcome

Tendy guides the user through **Promote MCP or tool to Tend**. Deterministic
helpers inspect and compare native configs, prepare a plan, apply it, verify
the shared runtime and undo changes. Tendy handles preferences and exceptions
that the helpers cannot resolve.

The [proposal and delivery plan](../mcp-promotion.md) define ownership,
authority, migration and verification. First scope: Tend-launched sessions,
MCP servers and portable custom tools. The user decides which tools to share
and who may use them with Tendy; there is no automatic access policy.

## Acceptance when implemented

- [ ] One daemon-owned process/client or portable implementation serves the
  selected tool to Tend-launched Claude Code, Codex, OpenCode and Pi through
  Tend MCP. Real-program evidence rules out duplicate native instances.
- [ ] Tendy uses structured, versioned inspect, compatibility, plan, apply,
  verify and undo helpers and handles insufficient helpers interactively.
- [ ] A reviewed plan records source, hosting/workspace context, tool set and
  access. Revision checks and retained receipts make retry and rollback preserve
  original setup and later edits.
- [ ] Discovery and invocation enforce current daemon authority, including
  revocation, moves and credential rotation. Skills convey use, not authority.
- [ ] Credentials stay private; transport/auth or tool portability gaps
  refuse clearly while keeping the original program configuration usable.
- [ ] Stateful/concurrent fixtures, lifecycle failures and real-program
  catalogue refresh prove the proposal's acceptance evidence.

## On resume

Review the generic SDK/client boundary, portable tool contract, native adapter
proofs and transport/auth scope before implementation. Keep Tendy orchestration
authored and runtime generic; resolve package additions separately. This
deferred ticket is not an instruction for an agent to implement now.

## Comments

2026-10-06 — Brian asked to define and retain this idea with Tendy in the
backlog because it is not urgent. A static CLI is not the intended interaction:
prebuilt code should handle repeatable work, and Tendy should step in to
understand the user's preferences and situation. The user decides access with
Tendy. This filing claims no runtime implementation.

### 2026-10-07 — Scoped project ownership

This ticket is adopted by the linked project; its existing acceptance and
evidence remain. Cross-project dependencies do not imply shared ownership.

### 2026-10-07 — Stays deferred (Brian)

Not in any delivery wave. Revisit after the Tendy host and NIGHT repairs land.

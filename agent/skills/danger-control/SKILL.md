---
name: danger-control
description: "Safety model for Brian's Pi setup: permissioned bash, typed tools, external mutation policy, and block handling."
allowed-tools: read grep find ls
---

# Danger Control

Use this skill when a task touches shell commands, permissions, cloud tools, GitHub/Linear mutations, secrets, customer data, or blocked command behavior.

## Safety Model

- Bash runs through `permission-bash` with an explicit `permissions.json` profile.
- Commands can match explicit `allow` or `deny` patterns.
- Project-local `.pi/permissions.json` normally merges with the global profile;
  context workspaces can set `mode: "replace"` so the context profile narrows the
  global bash allow/deny list.
- Unmatched commands go to the isolated `permission-reviewer` checker, which sees a bounded chat transcript plus the exact command and returns `allow` or `deny` with a visible reason.
- Typed tools are the preferred channels for PRs, MCP, web access, Linear, and browser automation.
- Direct secret dumps, force push, hard reset, cloud mutations, destructive infra actions, and write-method `curl` requests are denied by the profile or checker.

## Agent Rules

- Treat permission denies as final.
- If a bash result begins with `PERMISSION_DENIED`, stop using bash for that turn.
- Do not retry command variants to get around a block.
- Ask the user before permission-profile changes, exploit-style testing, production access, or new typed-tool needs.
- Never print secrets, credentials, tokens, customer documents, or PII.
- Prefer exact typed tools over bash for networked systems.

## When Blocked

Return:

- What was blocked.
- Why it was blocked.
- Whether a typed tool, profile change, or user action is needed.
- No workaround variants.

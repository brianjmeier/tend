# 20 — Pi tool discovery boundary

Status: ready-for-agent
Blocked by: 14
Type: research

Open question retained after the Arc G smoke diagnosis: should Tend keep
publishing every active tool schema to Pi eagerly, expose one stable Tend
meta-tool that searches or fetches operations on demand, or use a hybrid?

The hybrid worth evaluating keeps the stable agent primitives (for example,
draw and teardown/kill) registered directly while context-specific commands
are discovered only when needed. A single meta-tool could remove startup
dependence on full context discovery, but it may make model tool selection less
reliable and would give up first-class schemas for dynamically discovered
operations.

## What the research must answer

- Establish Pi's actual tool-registration and prompt behavior from current
  source and an executable probe: what is registered eagerly, what is merely
  selected on demand by the model, and what schema material enters each model
  request.
- Compare eager, meta-tool, and hybrid designs for startup availability,
  selection reliability, prompt/schema cost, authorization, replay, and
  context hot-reload behavior.
- Preserve Tend's existing public SDK, context, command, terminal, and agent
  contracts unless Brian separately approves an interface change.
- Recommend the smallest architecture only after measuring the present path;
  this ticket is explanatory research, not authorization to implement a new
  tool interface.

## Acceptance

- The answer distinguishes Pi registration from model selection rather than
  inferring one from the other.
- Evidence includes the exact Pi version and a repeatable local probe.
- The recommendation records migration and compatibility consequences and is
  reviewed before any implementation ticket is opened.

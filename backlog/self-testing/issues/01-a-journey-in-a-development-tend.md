ID: QA-1
Status: in-review
Landed:
Type: feature
Created: 2026-12-23
Project: self-testing

# A Tend in development reloads itself, and one journey runs through its real page

**Why**: Suites pass while a person's path through the real page and daemon is broken. Nothing in the repository walks one.

**What**: `bun run dev` replaces its daemon when the daemon's code changes. `bun run test journeys` starts that Tend with an empty home and a stand-in program, and walks a journey in a real page. It keeps the evidence and one result.

**How to verify**: `bun run test journeys first-run` passes. Change the words Home greets with, and it fails at that step with a picture. Edit a daemon file under `bun run dev`, and the open page answers again without a reload.

Design: [Tend tests and improves Tend](../../../docs/design/tend-tests-itself.md)

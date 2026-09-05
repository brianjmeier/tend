# Restore acceptance coverage against current workflow contracts

Status: resolved
Owner: root, transport
Type: task

## Acceptance

Run the opt-in acceptance suite using real daemon lifecycle and wire behavior,
with every model process and external service command owned by the fixture.
Use shipped templates when former external discovery templates no longer exist.
Preserve coverage for explicit admission, hierarchy, reports, cleanup, restart,
move, revive, and approval before work starts.

## Comments

The old fixture replaced only Terminal while external Workers now start agent
conversations and acknowledge asynchronous admission. Added an explicit fake
AgentProgram mode using the same daemon-owned process, plus a strict naming
command shim. Model configuration is asserted as conversation state; revived
coordinators continue rather than re-delegating the entire original plan.

The phone integration suite also left shared viewport, shell markers and
preferences in mobile mode. Fixed the owning test's teardown; the real
phone-to-App/Shell/detached ordering now passes 121 tests.

## Answer

Full opt-in acceptance passes: 30 tests, 1 existing manual-profile checklist skip, 230 assertions across 7 files. Core types pass. No fixture processes remain. Log: `/tmp/tend-acceptance-final-all.log`. Discovery uses shipped templates; Worker coverage retains the explicit read-only external source dependency.

A second full-order leak made window dimensions read-only in kit tests; the descriptor-preserving helper now scopes both kit and Shell overrides. The exact kit → Shell → App → screens sequence passes 150 tests without weakening assertions.

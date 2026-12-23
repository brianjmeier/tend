ID: QA-7
Status: backlog
Landed:
Type: feature
Created: 2026-12-23
Project: self-testing

# Window journeys run with computer use

**Why**: Five rows of the QA plan need a real window. Computer use never uses the installed Tend's own window, and should not.

**What**: The new computer use is on main since b81654de0. Once it is in a release and [a development Tend has its own window](06-a-window-of-its-own.md), a journey can act on that window alone. It works in the background, so the person keeps the pointer. With no permission it is listed as not run, never as failed.

**How to verify**: Walk quit and reopen while someone types in another app. Ask for the installed Tend's window: refused.

Design: [Tend tests and improves Tend](../../../docs/design/tend-tests-itself.md)

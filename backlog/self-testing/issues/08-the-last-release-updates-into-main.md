ID: QA-8
Status: backlog
Landed:
Type: task
Created: 2026-12-23
Project: self-testing

# The last release updates into main every day, not only on release day

**Why**: An update that loses data is the worst fault, and it is only tried while releasing.

**What**: A journey takes the last release's archive, makes gardens, chats and settings with it, then starts main on the same folder.

**How to verify**: It passes. Change a stored shape without a way to read the old one, and it fails naming what was lost.

Design: [Tend tests and improves Tend](../../../docs/design/tend-tests-itself.md)

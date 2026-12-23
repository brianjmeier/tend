ID: QA-6
Status: backlog
Landed:
Type: feature
Created: 2026-12-23
Project: self-testing

# A development Tend opens a window of its own

**Why**: Moving, quitting, notices and the overlay only show in a real window, and a second one looks like the installed Tend.

**What**: `bun run dev --window` opens a window on the development page with its own label, name and a mark on its icon. It has no updater and installs no launch agent. It refuses to run under the installed label. Rust is built again only when Rust changes.

**How to verify**: With the installed Tend open, start it, use it and quit it. The installed Tend keeps running, and its data and launch agent have not changed. Two worktrees each open one.

Design: [Tend tests and improves Tend](../../../docs/design/tend-tests-itself.md)

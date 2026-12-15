# UPK-548 — A Tendy can read back the notes and cards on its board, and export them

ID: UPK-548
Status: done
Landed: 874811c11e
Type: feature
Created: 2026-12-14
Project: upkeep
Priority: P2

## Why

`board.note` only writes. `board.component` reads regions, and `board.description` reads the garden description, but nothing reads a note or card back. A Tendy that wrote a page on its board cannot check what it wrote or hand it on, for example to a publishing tool. It has to keep its own copy or ask the person to copy it out.

## How it is proved

A Tendy calls `board.export` for its whole board or a selection. Tend writes standalone HTML, a Mermaid flowchart, or both, and returns each path with rendered previews the Tendy can inspect. The Tendy can pass a checked file to `files.give`.

`apps/daemon/src/compose-board-export.test.ts` checks the files and previews through MCP, including that an unselected card stays out of both files. Tests in `packages/renderer/src/boards/` cover named cards, diagram nodes, HTML elements and readable previews of long boards. `apps/daemon/src/boards/export.test.ts` checks incomplete exports are removed.

## Reports

Devbox, 1 filing. Last revision, report key prefix and build for each group

- 176 `e403790f8f72` (0.1.78)

## Comments

14 December 2026. Filed as a request from Codex's intake through revision 181. A Tendy reported the same gap through upkeep.report earlier today, when it could not read back a page it had noted in order to export it. That report joins this one.

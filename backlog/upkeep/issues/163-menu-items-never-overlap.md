# UPK-163 — Menu items never overlap: long labels truncate with a tooltip; PR rebase says "Rebase onto #<parent>"

ID: UPK-163
Status: done
Type: bug
Created: 2026-10-27
Project: upkeep

## Why

Report R-247: on the PRs page the ⋯ menu of a stacked draft showed "Rebase onto brian/the-4293-rls-documents-pl-pipeline-register-documents-and-replace". The label wrapped onto 4 lines inside a fixed h-7 row and drew over "Turn auto-merge on" and "Squash to one commit". Kit menu rows (`packages/kit/src/menu-button.tsx` ITEM, `packages/kit/src/overlays.tsx` MENU_ROW and the sheet rows) let their label spans wrap; the PRs rebase verb named the full base branch.

## What

- Kit: every menu, submenu, checkable, switch and sheet row label renders as `min-w-0 flex-1 truncate` on one line; the row's title is its own title or, failing that, its label, so the full text shows on hover. Trailing facts stay `flex-none`. Rows keep h-7.
- PRs: the rebase verb says "Rebase onto #<n>" when the row is stacked on another PR, otherwise "Rebase onto <base>" (so "Rebase onto main"). Its input is unchanged.
- Tests: `packages/kit/src/overlays.test.tsx` (a 120-character label truncates with the label as title, rows keep h-7, neighbours do not intersect) and `examples/stations/brian/stations/prs/view-presentation.test.ts`.

## Comments

- Landed in the commit "fix(kit): menu labels truncate on one line; PRs rebase names its parent PR". Size: install.

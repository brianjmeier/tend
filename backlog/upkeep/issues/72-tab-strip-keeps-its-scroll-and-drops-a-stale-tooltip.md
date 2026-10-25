# UPK-72 — The tab strip stays where you scroll it, and its tooltip hides while it scrolls

ID: UPK-72
Status: done
Type: bug
Created: 2026-10-25
Project: upkeep

## Why

Report R-130 (the Upkeep keeper). On alpha.141, scrolling a split pane's tab strip sideways with the trackpad kept snapping back so the active tab was in view, several times in a few seconds, and a hover tooltip stayed put while the tabs moved under it.

`Pane` in `packages/renderer/src/shell/PaneTree.tsx` scrolled the active tab into view in an effect keyed on `[path, active]`. A split renders each child with `path={[...path, index]}`, a new array on every render, so every re-render of a split pane (live status dots, subtitles) re-ran the effect. The tooltip is the tab's native `title`, which the strip's scroll never dismissed.

## What

- The scroll-into-view effect is keyed on `path.join(".")` and `active`, so it runs only when the pane or its active tab changes.
- `PaneTabs` hides its tabs' `title` from the strip's scroll until the pointer next moves over the strip, so a tooltip never floats away from its tab.
- Nothing else in the tab layout changes.

Tests in `packages/renderer/src/shell/PaneTree.test.tsx`: re-rendering a split with equal new paths does not scroll; changing the active tab scrolls that tab once; scrolling the strip drops the tooltip and moving the pointer brings it back.

## Comments

- Landed in the commit `fix(renderer): the tab strip stays where you scroll it and hides its tooltip while it scrolls`.

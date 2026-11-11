# UPK-423 — Zoomed out, board pages show as pictures of themselves, not giant outline text

ID: UPK-423
Status: done
Type: bug
Created: 2026-11-11
Project: upkeep

## Why

R-562 (report 306). Brian zoomed a board out to 23% and every page turned into its title and headings in enormous letters, so no page could be seen. Below 35% zoom with more than 4 pages near the screen, `pageShowings` (`packages/renderer/src/boards/on-screen.ts`) answered `"stand-in"`, and `HtmlPageStandIn` drew the outline at `fontSize = box.w / 8` (about 1,000 units on an 8,300 px page). It came in for speed: 16 live page iframes repainting on every pan. Brian: pages always show as themselves, and the speed comes from virtualization.

## What

- `pageShowings` answers `"picture"` where it answered `"stand-in"`. Off-screen pages stay `"hidden"` and mounted, as before.
- A pictured page shows a picture of itself. `pagePictureOf` (`packages/renderer/src/boards/page-picture.ts`) takes the page's own html, stripped as the frame strips it, and puts it in an SVG `foreignObject` with Tend's page stylesheet, the theme's tokens and its mermaid diagrams drawn, at its width and measured height, as a data URL (the desktop CSP allows `img-src data:`). It is cached by html, width, height and theme, and drawn again when any of them changes.
- `PagePicture` (`HtmlShape.tsx`) loads that SVG in a hidden `<img>`, and `PageFrames.paint` draws it once into a `<canvas>` at the screen's density at the 35% threshold, capped at 8 M pixels so a huge page can't take unbounded memory. The canvas is what shows. A plain `<img>` of the SVG was measured first and dropped: Chromium re-rasterizes the SVG's HTML on every newly exposed tile, so its raster cost was as high as live pages.
- The live page shows until the picture for the current html, width and theme is drawn, and again after the page goes live and comes back, so a page never shows blank or stale. The live document stays mounted under the picture, so pins hold to their elements, and the Comment tool, selection, moves and arrows work as before.
- `HtmlPageStandIn`, `pageOutlineOf` and the `"stand-in"` showing are gone.

Fidelity (Playwright WebKit, html-pages-many at 20%): the picture and the live page of the same page match in fonts, tables, kit chips and mono blocks. 2.8% of pixels differ, from downscaling.

Measurements, html-pages-many (16 pages), panning at 10%, 40 wheel steps, 1440×900 at 2×, on this Mac. Chromium totals from a CDP trace:

| | paint | raster |
|---|---|---|
| 0d75407a2's outline, as reported | 63 ms | ~480 ms |
| live pages, as reported | 630 ms | ~3000 ms |
| outline (main), re-measured, 4 runs | 65–83 ms | 364–711 ms |
| live pages, re-measured, 5 runs | 1,519–2,979 ms | 266–1,480 ms |
| picture as SVG `<img>` (dropped), 7 runs | 45–145 ms | 630–2,943 ms |
| picture as canvas (shipped), 4 runs | 52–139 ms | 65–213 ms |

WebKit has no paint/raster trace in Playwright, so it was measured by frame gaps over the same pan: canvas pictures p95 26–47 ms (max 35–216), live pages p95 134–146 ms (max 152–171).

## Comments

- Landed in the commit carrying `R-562 · UPK-423` (`fix(renderer): zoomed out, board pages show as pictures of themselves, not giant outline text`).

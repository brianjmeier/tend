# UPK-347 — board.read as image draws a page that has no captured face at its stored size, and says it is a text stand-in

ID: UPK-347
Status: done
Type: bug
Created: 2026-11-04
Project: upkeep

## Why

R-475 (report 197). An agent checked a board's layout with `board.read` and `as: "image"`. No open app had captured its pages, so each one was drawn from its text. That drawing was as tall as its own text layout, not the page's stored `h`, so the image showed overlaps that were not real and missed real ones. The agent trusted the image and missed a real overlap. The answer's `pages` map said "text" and nothing more.

## What

- `packages/boards/src/board-svg.ts` `pageBody`: a page drawn from its text uses its stored `w`×`h` for the outline and the clip. Text that runs past the stored height is cut two lines above the bottom, and a closing `…` line marks the cut. A captured page still draws at the height of its capture.
- A shape anchored into a page draws at the placement the app measured and stored. It uses the text layout's reserve only when no placement is stored. This was already the behaviour; a test now pins it, figure anchors included.
- `board.read` as an image keeps `pages`. When any page is "text" it also adds `standIns`: "pages drawn as text stand-ins at their stored size: their content isn't the app's rendering; their boxes and the shapes around them are". The line lives in `BOARD_IMAGE_STAND_INS` in `board-page-face.ts`. The board.read catalogue entry, the `BoardReadAnswer` type, the generated Rust wire and `docs/board-authoring.md` say the same.

Tests: `packages/boards/src/board-svg.test.ts` checks a 701-high stored page with a short body, a 386-high page whose long body is cut with an ellipsis, a placed and an unplaced figure anchor, and a captured page at its capture height. `apps/daemon/src/sessions/session-boards.test.ts` checks that `standIns` is there when a page is text and absent when every page is captured.

## Comments

- Landed in the commit that adds this ticket.

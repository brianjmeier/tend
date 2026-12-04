ID: BOARD-08
Status: needs-triage
Type: feature
Created: 2026-12-04
Project: board-and-comments
Spec: [Board and comments](../spec.md)

# Every board zooms, Home's included

**Why**: Brian, 4 Dec: "zoom should be a thing everywhere, including home." Remember the rule: everything I can do agents can do.

**What**: Home's board has the same − % + Fit bar and the same camera as a garden's. An agent can set the person's view the same way: zoom, fit, and bring one element into view.

**How**: Home's template (`HOME_TEMPLATE`, `toolkits/board/index.ts:3`) is a plain `Stack` with no `Conversation`, and only `Conversation` holds the canvas and the `Zoom` bar (`apps/app/src/descriptions/parts/conversation/conversation.tsx:249-270`, 676). Lift the canvas out of `Conversation` into the one part every board is drawn in, so no template can leave it out. Add one tool for the view, which the bar's presses also call.

**How it is proved**: Home in the app zooms and fits; the tool moves the view in a test of the part.

## Comments

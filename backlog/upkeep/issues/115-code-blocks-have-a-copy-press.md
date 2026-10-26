# UPK-115 — Code blocks in chat get a Copy press, so text an agent hands over lands on the person's own clipboard

ID: UPK-115
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

R-171 (report 92). keen-zebra, on a devbox, wrote a long SQL query for Brian to paste into the ke-prod Supabase editor on his Mac. Brian had to select the block out of the chat by hand, because `pbcopy` and `xclip` on the devbox reach only the devbox. `packages/renderer/src/chat/chat-markdown.tsx` drew a fenced block as a bare `<pre><code>` with no copy control, and the person's client is the only thing that can reach their clipboard.

## What

- Every fenced code block in chat has a Copy press in its top-right corner, beside its language. It shows on hover and on keyboard focus, and always on touch screens. A press writes the block's full text to the person's own clipboard and toasts "Copied", plus the language when there is one ("Copied sql"). When the clipboard refuses, the toast says "The clipboard refused".
- The clipboard is renderer IO: `RendererIO.clipboard` (`packages/renderer/src/platform/clipboard.ts`), provided at the root like timers and ids. The browser adapter uses `navigator.clipboard.writeText`. For text still being read, it hands the clipboard a `ClipboardItem` promise so that the press remains the gesture that writes.
- A message cut short in view gives its blocks the whole message, read the way edit and "show the rest" read it (`controller.completeEntry`). Copy writes the whole block, never the part on screen; a message too large to read here toasts that instead. Only a block whose fence is still open reads the whole message, and it copies only when exactly one whole block starts with what is shown. A closed block copies what it shows, so Copy never writes a different block that happens to start the same way. `completeEntry` now resolves once the model shows the whole entry.
- Every program's presence says: "To hand the person text to paste (a query, a command, a draft), put it alone in one fenced block; the chat gives it a Copy press." The presence guards that kept CLI teaching out now forbid "command line", not every "command".
- No new verb: an agent never writes the person's clipboard. The person's press is the confirm.

Tests: `chat-markdown.test.tsx` (exact text, language toast, refusal, cut block copied whole, closed block never swapped for a longer one, ambiguous cut refused, too large), `SessionSurface.test.tsx` (a cut head-first turn copies the whole block read after the press; a refusal toasts), `renderer-io.test.tsx`, `agent-guidance.test.ts`, `apps/cli/src/mcp.test.ts`, `tooling/station-vocabulary.test.ts`.

Size: install.

## Comments

- Landed in the commit that adds this ticket.
- `tooling/station-vocabulary.test.ts` also places GitHub's `StatusContext` in `prs/facts.ts` and `prs/testing/tend.ts`, where fb4db65 moved it. That commit had left the guard red on main.
- `SessionSurface.test.tsx`'s composer tests fail intermittently on this machine, on clean main too: React stops dispatching input and keydown to the textarea for the rest of the run. Reruns pass (208/208 alone, 260/260 with the chat tests).
- `tooling/station-rules/prs-soundness.test.ts` ("changing every unrecorded PR fact…") fails the same way on a clean `origin/main` worktree (ec5df43). It is not touched here.

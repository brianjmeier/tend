ID: BOARD-05
Status: needs-triage
Status was: todo
Type: feature
Created: 2026-11-30
Project: board-and-comments
Spec: [Board and comments](../spec.md)

# The chat fills an empty board, and a reveal makes room for what it shows

**Why**: 30 Nov: "when nothing is drawn on a board, the composer chat should expand automatically. When something is showing, reveal (hope we ported that tool) should shrink the chat enough to show the element." The reveal tool was not ported: `tendies.revealed` is declared on main and served by nothing, and no toolkit has it.

**What**: When a garden's board has nothing drawn for the person, the chat is shown at its largest by itself, and goes back to the person's own size when something is drawn; that choice is never overwritten. An agent holding the board's tools can reveal one thing on its board; the page scrolls to it and shrinks the chat just enough not to cover it, to a size the person could have chosen. A garden out of view is not pulled into view: the reveal happens once when it is opened. The tool answers revealed, or kept for later, never seen. The page can do the same act through the same code.

**How it is proved**: Through the tool and the page: an empty board, the first thing drawn, the last removed, a reveal of a covered thing, an uncovered one, one that is gone, in a garden out of view. Looked at wide and narrow.

**Ref**: FD-R253. Old code on `backup/main-before-gardens`: `packages/protocol/src/session-reveal.ts`, `apps/daemon/src/sessions/session-host.ts` (`revealSession`).

## Comments

9 Dec: the reveal half is built on `claude/dreamy-antonelli-7df28f`, as Brian chose, by growing `board.view` rather than porting `sessions.reveal`. `bring` takes a region as before; `note` takes a note; `element` takes a region and the id of one element of its html page (a markdown or scripted page is refused, naming the region to bring instead). On the page the chat steps down one size at a time, and only while it crowds what is shown; an element inside closed folds opens them. A Tendy's view of a garden out of view still moves it only if that garden is opened next (FD-R180). The unserved `tendies.revealed` is gone. Still open: the empty board filling with chat; the answer says `view`, not "revealed" or "kept", because the daemon does not know which garden the person has in view; and a view asked while the window was closed is not replayed when it next connects.

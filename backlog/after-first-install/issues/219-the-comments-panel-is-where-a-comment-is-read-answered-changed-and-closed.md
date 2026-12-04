ID: AFTER-219
Status: done
Landed: 11ff46af71
Type: bug
Created: 2026-12-02
Project: upkeep
Spec: [After the first install](../spec.md)

# The comments panel is where a comment is read, answered, changed and closed

**Why**

The owner, 2 Dec, looking at the Comments panel of a board with one sent
comment and one new reply: "this commetns ui is really bad. Replies are
awkard and I cant resolve or delte comments or edit those I haven't
sent", then: "or reply again".

The panel only lists. A press on a row opens the thread in a box at its
pin on the board, which may be far from what is in view; reply, resolve,
reopen and a draft's edit exist only in that box
(`apps/app/src/comments/thread.tsx`, `composer.tsx`). A new reply shows
in the panel as one cut line. Nothing deletes a sent comment or clears
resolved ones (AFTER-182).

The panel was a copy of the old app's, by his word of 1 Dec (AFTER-181).
Today's words are about that copy, so the old app is no longer the bar.

**What**

- A Sent or Resolved row opens in the panel, in place: his comment
  whole, every reply whole with who and when. One row open at a time.
  Its pin comes into view on the board; the same thread is never shown
  twice at once.
- Under the open thread: a reply field that is ready again after each
  reply, Reply, Resolve; on a resolved thread, who resolved it and
  Reopen.
- A thread reads as a conversation, in the panel and in the board's
  box: one component draws both.
- A draft is edited in the panel, in place, and can still be held back
  or removed.
- Delete on a sent thread and Clear resolved on the Resolved group
  (AFTER-182, built in the same lane).

**How**

`apps/app/src/comments/panel.tsx` and `thread.tsx`; the two verbs as
AFTER-182 lists them. Brief kept beside the worktrees,
`comments-panel-BUILD.md`. The lead looks at the pictures before it
lands.

**How it is proved**

Through the app's tests with the fake client, invented names: a press
on a sent row shows its replies whole in the panel and no box on the
board; two replies sent one after the other from the panel both reach
the fake; Resolve and Reopen from the panel; a draft reworded in the
panel is the one sent; a deleted thread is gone from the panel and from
what the Tendy reads and is in the store's kept history. Pictures at
1440 and 390, light and dark.

- 2 Dec, 10:47 (FD-R424): found in use, read, filed and in build.
- 2 Dec, 12:31 (FD-R434): on main. Leftovers in AFTER-226.
- 4 Dec: closed as landed. Brian, 4 Dec: "Close those 51." Evidence: 11ff46af71; its leftovers are in AFTER-226.

ID: BOARD-1
Status: done
Landed: b91ae568ba
Type: bug
Created: 2026-12-22
Project: boards

# A reload keeps the view a board was left in

**Why**: Place a card far from the others, press Fit, and reload on a
desktop. The board comes back at 100% with that card off screen, and the view
that was kept is overwritten. Fit brings the cards back. Leaving the board and
coming back without a reload keeps the view.

Seen on 22 December in Chromium with the real daemon: a card at -900, -700,
kept at 45%. A card far to the right did the same before boards lost their
edges (#222), so that change did not bring it.

**Cause**, traced in Chromium: the first read of a loading page finds the
column with no width, so no card is laid out and the board falls back to
100%. The canvas then moves up 10 px as the page settles, and `resized`
(`apps/app/src/descriptions/parts/conversation/conversation.tsx`) kept that
fallback as if the person had chosen it. A board with no placed card moved
down 10 px on each reload the same way. At phone width in a browser the view
was dropped, without being overwritten.

**What**:

- A reload shows the view the board was left in, at the same zoom.
- Nothing overwrites the kept view before the placed cards are measured.

**How to verify**:

- The steps above, at desktop, iPad and phone size, with a card to the left
  and above, and with one far to the right.
- A window that really changes size still keeps what was in view.

**Done**: `resized` keeps the stored view as it is until something on the
board has been laid out. Tests cover a card far left and above and one far
right, fitted and at a chosen zoom, at desktop, iPad and phone size; all
twelve fail without the fix.

**Checked** in Chromium with the real daemon on a disposable folder, three
reloads each, at 1440, 1024 and 390 px wide, also with no placed card. After
the fix, folding the sidebar left the cards where they stood, and a smaller
window kept the view.

**Not checked**: the installed Mac app, the phone and iPad apps, WebKit, and
a placed note (the card placed was a region).

ID: ASK-3
Status: done
Landed: 9a663d4b4
Type: bug
Created: 2026-12-23
Project: asks

# Open link on a look opens on the first click

**Why**: A card that is not selected takes the first click on any link to select
itself (`linked` in `apps/app/src/descriptions/card.tsx`). That is meant for
links inside a card's text. Open link on a look is drawn as a button, and a
card's own buttons act on the first click.

**What**: Open link opens on the first click. A link in a card's text still selects
the card first.

**How to verify**: click Open link on a card that is not selected: the page opens. Click a
link in a text card that is not selected: the card is selected.

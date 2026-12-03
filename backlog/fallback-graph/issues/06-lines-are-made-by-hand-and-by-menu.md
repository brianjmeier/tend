ID: FG-06
Status: done
Status was: done (built on brian/fallback-graph; its one-map shape is replaced by FG-08 to FG-12)
Type: task
Created: 2026-11-27
Blocked by: FG-05
Spec: [Fallbacks as a map you connect by hand](../spec.md), section 4

# Lines are made by dragging from one card to another, or by Connect…, and changed from their label

**Why**: "you connect through conditions to set them up": the conditions are chosen from a menu, never typed.

**What**: A drag from a card's Connect glyph shows a line following the pointer; released over another card it opens the condition menu, then the back menu, and saves the line; released elsewhere it makes nothing. Connect… on a card's menu does the same with menus: condition, then the other cards by their words, then back. A line's label opens: change the condition, change when it comes back, try it earlier or later among the card's lines on the same condition, remove. Two lines one each way between two cards bend apart; two on one condition say which is tried first. A line that would repeat one the map has, or arrive at its own card, is not offered.

**How it is proved**: tests beside the canvas: a drag A → B and the menus "Too many requests (429)", "Comes back when it frees" write that line; Connect… makes the same line from the keyboard alone; changing and removing a line from its label each write the map; the line's words show on the canvas and in the card's description. A daemon test from FG-03 run on a map made in the app. A demo video.

**Ref**: `apps/app/src/kit/menu.tsx` (`PressMenu`), the canvas of FG-04.

## Comments

ID: AFTER-181
Status: in-review
Type: bug
Created: 2026-12-01
Project: upkeep
Spec: [After the first install](../spec.md)

# Commenting on a board works as it did before Gardens

**Why**: 1 Dec, on the installed app. His words: "I also dont have a propoer commenting mode. I have to click comment icon, then on the spot, and commenting takes out of the mode. We should copy this exactly as it was on the pre gardens version, was much better." With a picture of one open comment on a long page card: "some possible improvements with comments bubbles". His standing rule of 18 Nov: what the old app had comes over whole; a gap is a defect.

**What**: The old app's commenting, kept whole on `origin/backup/main-before-gardens`, is the spec:
- **The mode.** A comment press in the board's zoom bar and the key N turn it on. The cursor is a crosshair. The mode stays on comment after comment. Esc closes an open composer first and then leaves the mode; the press, or the panel's ×, leaves it too.
- **Where a press lands.** On a card it opens the composer there. On a page's block it opens on that block. On the words of a page drawn in a frame, the comment names the words under the press: about twelve, cut on a word with the cut shown, under the nearest heading. Never a percentage. With no words under the press, it names the card. A second press elsewhere keeps the unfinished words as a draft on what they were about.
- **The panel.** While the mode is on and the board is at least 780 px wide, the panel docks at the right, 300 px wide, and 312 px of the board is kept for it. It holds Drafts, Sent and Resolved. Resolved comments are hidden until "Show resolved". A tick holds a draft back. "To Thistle", "2 comments to send · 1 held back" and "Send 2" sit at its foot. On a narrower board a 44 px bar stands at the foot above the zoom bar, says what waits and to whom, and opens the panel floating (360 px). On a phone it opens as a sheet.
- **The open comment.** It covers neither its pin nor the words it is on, and stays 8 px inside every edge. His words come first, then what the Tendy will read, in the words it gets. "Not sent" is said once.
- **Arrow chips.** An arrow chip never stands on a card's words.
- **Two verbs follow in 182.** Deleting a sent comment and "Clear resolved" are [their own ticket](182-a-sent-comment-can-be-deleted-and-resolved-ones-cleared.md), ruled out of this lane on 1 Dec.

**How**: On `brian/selection-ring`, test first per step. Old numbers ported: `PIN_PX` 24, `PANEL_RESERVE_PX` 312, `PANEL_FLOAT_PX` 360, the composer's `placeBeside` with the words' box to avoid. `On.spot` gains `words` and `heading`; threads kept before decode with none. The lane's ring (161, part 1), never-lost drafts (165) and drag-select (167) stay. The table of old against new, what was ported from which file, and the checks are in `comments-land-REPORT.md` beside the worktree.

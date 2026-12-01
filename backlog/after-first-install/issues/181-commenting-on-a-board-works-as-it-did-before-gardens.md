ID: AFTER-181
Status: done
Type: bug
Created: 2026-12-01
Project: upkeep
Spec: [After the first install](../spec.md)

# Commenting on a board works as it did before Gardens

**Why**: 1 Dec, on the installed app. His words: "I also dont have a propoer commenting mode. I have to click comment icon, then on the spot, and commenting takes out of the mode. We should copy this exactly as it was on the pre gardens version, was much better." With a picture of one open comment on a long page card: "some possible improvements with comments bubbles". His standing rule of 18 Nov: what the old app had comes over whole; a gap is a defect. Later the same day: "I also noticed that there's a chance comments get removed, when the elemtn is removed, and I can't see the replies".

**What**: The old app's commenting, kept whole on `origin/backup/main-before-gardens`, is the spec:
- **The mode.** A comment press in the board's zoom bar and the key N turn it on. The cursor is a crosshair. The mode stays on comment after comment. Esc closes an open composer first and then leaves the mode; the press, or the panel's ×, leaves it too.
- **Where a press lands.** On a card it opens the composer there. On a page's block it opens on that block. On the words of a page drawn in a frame, the comment names the words under the press: about twelve, cut on a word with the cut shown, under the nearest heading. Never a percentage. With no words under the press, it names the card. A second press elsewhere keeps the unfinished words as a draft on what they were about.
- **The panel.** While the mode is on and the board is at least 780 px wide, the panel docks at the right, 300 px wide, and 312 px of the board is kept for it. It holds Drafts, Sent and Resolved. Resolved comments are hidden until "Show resolved". A tick holds a draft back. "To Thistle", "2 comments to send · 1 held back" and "Send 2" sit at its foot. On a narrower board a 44 px bar stands at the foot above the zoom bar, says what waits and to whom, and opens the panel floating (360 px). On a phone it opens as a sheet.
- **The open comment.** It covers neither its pin nor the words it is on, and stays 8 px inside every edge. His words come first, then what the Tendy will read, in the words it gets. "Not sent" is said once.
- **Arrow chips.** An arrow chip never stands on a card's words.
- **A comment outlives what it was on.** Nothing he wrote is deleted, hidden or unreachable because its target left. If the words are found again, the pin moves to them. A thread whose page, region or ask left the board stays in the panel under "No longer on the board", named by the words it was on. It opens there whole, to answer, resolve and reopen. Only he removes a comment.
- **Replies are seen.** A reply not yet seen is marked on its pin and on its panel row, with how many and the newest reply's first words, in the mode and out of it. With the panel closed, the bar at the foot says so. A reply counts as seen once its thread is open on screen.
- **Two verbs follow in 182.** Deleting a sent comment and "Clear resolved" are [their own ticket](182-a-sent-comment-can-be-deleted-and-resolved-ones-cleared.md), ruled out of this lane on 1 Dec.

**How**: On `brian/selection-ring`, test first per step. Old numbers ported: `PIN_PX` 24, `PANEL_RESERVE_PX` 312, `PANEL_FLOAT_PX` 360, the composer's `placeBeside` with the words' box to avoid. `On.spot` gains `words` and `heading`; threads kept before decode with none. The lane's ring (161, part 1), never-lost drafts (165) and drag-select (167) stay. The table of old against new, what was ported from which file, and the checks are in `comments-land-REPORT.md` beside the worktree.

## Comments

- 1 Dec, 19:38: on main at 0c69e20a83, the whole suite 13 of 13 green (FD-R390). Fit as a glyph alone under 240 px is checked by the seal bed's 200 px row only; no picture of it exists.

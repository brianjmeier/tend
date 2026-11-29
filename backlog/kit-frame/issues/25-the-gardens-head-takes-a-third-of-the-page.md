ID: FRAME-25
Status: in-review
Type: task
Created: 2026-11-28
Spec: [The app drawn from the kit](../spec.md)

# The garden's head takes a third of the page

**Why**: Brian, 28 Nov: "the title and everything around 'Devbox check' is too big and not important. Using valuable space for the chat and board." Above the board sit Out and the path, a 32 px name (`--text-garden-title`), the role chip line, Say…, the state line and the standing line: about 280 px of a 640 px pane.

**What**: The head takes one line, or two at most. Options in [the prototype](../garden-layout/prototype.html), section FRAME-25:
- A: one row holds back, the path, the name at pane-title size, role, machine, standing and age. The name still renames in place.
- B: the path and the head merge into one strip under the tabs, and the standing moves to the top of the conversation.
- C: the big name shows on arrival and shrinks to A's row on scroll.
- D: the old desk head (`origin/backup/main-before-gardens`, `packages/renderer/src/shell/StationPage.tsx`): the name at 15 px, one meta line (role · machine · model · age · repository), and the state dot and ⋯ at the right.

**Ruled (28 Nov)**: option B, "The tab is the head" (FD-R92). The path and the head merge into one strip under the tabs (back · Home › name · role · machine, then the garden's presses); the standing and its age move to the top of the conversation.

**How it is proved**: On a 640 px pane the canvas starts within 40 px of the tab strip, right under one strip with back, path, name, role and machine. The standing and its age head the conversation, and with the conversation collapsed they show in the foot. Double-clicking the name renames the garden.

**Ref**: `apps/app/src/descriptions/parts/head/head.tsx` (`PageHead`, `DrawnHead`), `parts/details/details.tsx`, `apps/app/src/design-system.css` (`--text-garden-title`), FD-R15 (path in the pane).

## Comments
2026-11-28: Brian locked in option B ("F25 B"). Status set to ready-for-agent.
2026-11-28: Built on brian/night-framehead: one strip under the tabs (‹ alone, the path as quiet words, the name a press Tab reaches, bare machine, 28 px presses); the conversation opens on the standing, its age, then the state words; the last-said line is gone outside the transcript. Status set to in-review.
2026-11-28: Second fix round: the name in the strip renames on Space and by a screen reader, focus stays where the person went after a refused rename, and Out and Path drawn alone take the strip's quiet look. Status stays in-review.
2026-11-28: on main as one commit, after two review rounds and two looks by eye; it reaches the Mac and the devbox with the first install of the night.

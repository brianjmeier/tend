ID: AFTER-105
Status: done
Type: improvement
Created: 2026-11-30
Project: upkeep
Spec: [After the first install](../spec.md)

# Home moves to another machine by the person's press

**Why**: 30 Nov: "we either need to move Home to the devbox or put the Theo Garden inbetween. No agent on the mac can run work stuff, the devbox is for work stuff. I lean towards moving Home", then, shown both ways side by side: "move home". Today Home is started once on one machine, is never ended, and a second start answers "Moving it to another machine is not built".

**What**: On a linked machine's row, one press moves Home there, asking once more in place with what moves and what does not. It moves the same Home: its id, its settings (the fallbacks are kept on it), its board with what waits on it, and the text of its conversation, from which Home goes on in a new session on that machine's own programs. The gardens under it stay where they are and stay its gardens. Secrets never cross the link: the press says which ones must be given again on the new machine. It is refused, in whole words, while Home is in a turn, for anyone but the person, and for a machine Tend does not link. The hand-over is two confirmed steps: at every point a daemon can stop, there is exactly one Home when both are back.

**How it is proved**: Two daemons in one test, through the procedure the page calls: Home with a garden on each machine is moved; the garden on the first machine still reads Home's settings up the chain; Home's board, asks and conversation text are on the second machine and gone from the first; a word said to Home reaches it there. The daemon is stopped at each boundary of the hand-over in turn, and after both are back exactly one Home exists with nothing lost. Moved back, it is the same again. Not proved by tests: a real move between his Mac and his devbox; that is his press after the install.

**Ref**: FD-R237. The read it stands on is `home-move-READ.md` beside the worktrees.

## Comments
- 30 Nov: third round built (the generation rule) and read by a third reviewer: sound between two machines, six findings, the worst needs a third linked machine. Fourth round running (FD-R281); nothing on main yet.
- 30 Nov: fourth round built and read by a fourth reviewer: sound to press between his two machines; one fault before it lands (what is seen is kept per machine, not per Home). Fifth round running (FD-R285); nothing on main yet.
- 30 Nov, 16:30: fifth review (sound to press, one fix before landing) and a sixth round: a Stop that arrives before its take is remembered; a Leave never ends on words that contradict "took Home"; the notice says nothing the row says; the listing gap after the drop is closed (FD-R288, FD-R290). On main at `3b5d74c76f`, whole suite green, seal included. What is left is his one press between his two machines, both on this build.

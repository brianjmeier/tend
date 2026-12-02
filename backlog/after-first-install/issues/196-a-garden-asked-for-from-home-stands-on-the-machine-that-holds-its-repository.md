ID: AFTER-196
Status: done
Type: bug
Created: 2026-12-01
Project: upkeep
Spec: [After the first install](../spec.md)

# A garden asked for from Home stands on the machine that holds its repository, and its builder starts

**Why**: The person, 1 Dec, showing a conversation with Home on the installed build: "I expected this to work but it didnt", then "can you fix it and make thaht work?". He had asked Home's Tendy for a new garden for one-off tickets and an agent to build on a draft pull request. Home runs on his Mac; the repository is held only on his other machine, the only one his work may run on.

**What happened**:

- Home's Tendy started the garden on the Mac and wrote that this machine has no repository.
- The garden's Tendy found no repository and an ask went up: "Give its path on this machine, and add it to Tend if it isn't listed there yet."
- A row of Home's conversation read "This row could not draw in 2 places: not a TendyId" with the garden's name, which has a space in it.
- He answered in chat: the other machine, the work repository. The ask showed "You picked" with a choice it had offered, and nothing chose a repository. Home's Tendy called `messages.withdraw` on the answered ask and was refused in words that named the garden's Tendy by a name no row had shown.
- Home's Tendy wrote that it cannot choose a repository of the other machine from Home, and told the garden's Tendy to try. It could not either, and asked him again on its board. The builder never started.

**What**: His one sentence ends with the garden on the machine that holds the repository, that repository chosen, and a builder at work, and he is asked nothing Tend can read.

- A Tendy can learn which machines are linked and which repositories each holds, and can start a garden on one of them.
- A garden that stands on the wrong machine can be put right without the person, or the Tendy is told the one honest way (end it, start it there).
- A row never fails to draw because a Tendy is named by its name.
- One Tendy has one name in every row, mail and refusal the person reads.
- An ask never offers a choice that nothing can act on.
- The words a Tendy reads about repositories and machines lead it to the above, and are tried on a weak model.

**How**: A map first, read only (`far-garden-MAP.md` beside the worktrees): what `garden.start`, `garden.repositories`, `garden.chooseRepository` and the asks do across machines on main, what is already right since 0.1.28, and the smallest whole. Then built test first on two daemons in one test.

**How it is proved**: To be written from the map. At the least: on two daemons, Home on the first and a repository held only on the second, a Tendy's calls end with a garden on the second, the repository chosen and a builder started; the row with a Tendy named by a name with a space draws; a weak-model trial of the words ends on the same calls.

**2 Dec**: built on brian/far-garden, in review. `garden.machines` lists each linked machine with the repositories it holds, `garden.chooseRepository` chooses for a garden on another machine there, a mail to a garden by its name draws, a settled ask names its asker as the person reads it now, and the words were tried on Haiku (20 of 20 on the last round). Report: far-garden-REPORT.md beside the worktrees.

**2 Dec**: a repository chosen by a Tendy for a garden on another machine is written there in the person's hand, through the board's own settings.write (as Home's settings.add decisions are), so the far record names the person, not the Tendy that chose.

- 2 Dec, 07:55: on main at e3b8e01d61.

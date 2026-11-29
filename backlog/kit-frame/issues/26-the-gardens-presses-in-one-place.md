ID: FRAME-26
Status: in-review
Type: task
Created: 2026-11-28
Spec: [The app drawn from the kit](../spec.md)

# The garden's presses are spread over five places, and Say… repeats the composer

**Why**: Brian, 28 Nov: "CTAs like Say, choose repo, details, open terminal are all over the place. They could be centralized. Say is even redundant if it does the same as just typing in the chat." Today they sit in seven places:
- Out and Home at the top left
- Choose a repository and Details at the top right
- Say… under the name
- Open terminal at the end of the standing
- Comment above the board
- Tend, Start a Tendy and Stop in the foot

**What**: Say… goes; with the conversation on screen, S focuses its composer (FD-R46 already does this when the talk is beside the board). The garden's other presses gather in one place. Options in [the prototype](../garden-layout/prototype.html), section FRAME-26:
- A: one cluster at the end of the one-line head. The repository is a picker chip ("No repository" opens the picker), Open terminal is a glyph, and ⋯ holds Details, Rename, Start over and Archive. The foot keeps Tend, Start a Tendy and Stop.
- B: everything goes in the foot, beside the Tendy's picture.
- C: split by owner. What belongs to the Tendy's session (model, Open terminal) heads the conversation; what belongs to the garden (repository, ⋯) ends the head.

**Ruled (28 Nov)**: option A, "One cluster at the head's end" (FD-R92). Say… goes; S focuses the composer. The repository picker chip, Open terminal and ⋯ (Details, Rename, Start over, Archive) sit together at the end of the head strip (FRAME-25 B); the foot keeps Tend, Start a Tendy and Stop.

**How it is proved**: A Gardener's garden shows no Say… press. Typing into the composer and pressing S both reach the Tendy. Choose a repository, Open terminal and Details are all within one cluster of the head, and the Details count of FRAME-20 shows on ⋯ or on the Details item.

**Ref**: `parts/head/head.tsx` (`SayTo`), `parts/strips/` (Choose a repository), `parts/details/details.tsx` (Open terminal), `parts/more/`, `apps/app/src/descriptions/region-kinds/say`, FD-R70 ("Say…").

## Comments
2026-11-28: Brian locked in option A ("F26 A"). Status set to ready-for-agent.
2026-11-28: Built on brian/night-framehead: one cluster ends the strip (the repository chip with the name alone, Open terminal, ⋯ with Details, Rename, Start over and Archive); the way back is a row of the chip's picker in whole words; no shipped template names Details. Status set to in-review.
2026-11-28: Second fix round: the way back says "Use no repository" at Home, names the garden above, waits on a machine not heard from, and reads the same in Settings; the cluster is never wider than the strip on a phone. Status stays in-review.
2026-11-28: on main as one commit, after two review rounds and two looks by eye; it reaches the Mac and the devbox with the first install of the night.

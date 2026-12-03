ID: AFTER-123
Status: needs-triage
Status was: todo
Type: improvement
Created: 2026-11-30
Project: upkeep
Spec: [After the first install](../spec.md)

# A Tendy's work folder is Tend's: given at its start and gone when it ends

**Why**: 30 Nov, on the work machine's home folder full of leftovers: "the work folders should be handled by tend, not be agents alone. This way of creating work folders make work outlive its worker and fills storage. We should fix that workflow from root." Today an agent that needs a place for files that are not code (a recording, a report, a download) makes a folder wherever a skill tells it to, in the home folder, and nothing ever removes it. Tend already owns a Tendy's worktrees and sweeps them when the Tendy is gone; it owns nothing for the rest.

**What**: Tend makes one work folder for each Tendy when it starts, inside Tend's own state on the machine the Tendy runs on, and tells the Tendy where it is, in what the Tendy reads at its start and as a value its program is started with, so any tool or skill can name it without asking. The folder is removed when the Tendy ends, by the same sweep that removes its worktrees, and never while it only rests. What must outlive the Tendy leaves the folder first: code is committed, a file for the person is given with the tool that already gives files. Ending a Tendy whose work folder still holds something says so in the same place it says what it never committed ("Ending a Tendy strands work it never committed", AFTER-98). A garden's page shows what its Tendies' work folders hold in size, so a person can see storage before it fills. Skills stop naming a place in the home folder: they say "the work folder Tend gives you", and outside Tend keep their own rule.

**How it is proved**: A test through the start procedure: a started Tendy is given a folder that exists, on its own machine; two Tendies never share one; after the Tendy ends and the sweep runs the folder is gone; a resting Tendy keeps its folder across a restart of the daemon; a folder of a Tendy no longer on the roster is swept at the next start. Time and files come in through the interfaces the worktree sweep already takes. One real Tendy on the cheapest model is asked to record something and is seen to write it in its work folder and not in the home folder.

**Ref**: FD-R268. `apps/daemon/src/worktrees/` (the sweep and its owner), `apps/daemon/src/compose.ts:441` (`sweepEvery` over the roster), the brief a Tendy reads at start, `brian-setup` skill `video-demo` ("Work in `~/<ticket>-work/video/`").

## Comments

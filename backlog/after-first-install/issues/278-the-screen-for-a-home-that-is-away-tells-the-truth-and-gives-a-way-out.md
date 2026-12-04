ID: AFTER-278
Status: done
Landed: f1686ca2c7
Type: bug
Created: 2026-12-03
Project: upkeep
Spec: [After the first install](../spec.md)

# The screen for a Home that is away tells the truth and gives a way out

**Why**: Home ran on another machine, whose daemon lost its state and came back holding no Home. The window then showed a sprout and "Home was moved from this machine, and has not been heard from yet.", with no press, no sidebar and no Settings. The sentence was not true either: the machine was connected and answering. His words: "we need a way out of this screen".

**What**: On the away and the unheard screen he sees, per machine Home could be on, what is true (not answered yet; connected and holds no Home), the presses that exist (start or connect that machine, Settings › Machines), and "Set up Home again", offered only when every such machine has answered that it holds none.

**How**: One description in `packages/view` for both cases, drawn by one component, in place of the two bare empty states in `apps/app/src/garden-app.tsx`. The first-run place page already has the rows and link stages.

**How it is proved**: View tests on the description for each case; an app test that each press does its thing; the lead's look at 1440 and phone width, light and dark.

- 3 Dec, 19:28 (FD-R547): filed from the incident on the devbox; being built on `brian/away-out`.
- 3 Dec, 20:55 (FD-R548): reviewed twice with pictures. The press reads "Start a new, empty Home" and counts every linked machine; with no machine linked the screen says so and offers it. Held at the landing by one red test: the field added to what the window reads must move the protocol's fixture and the wire's mark.
- 3 Dec, 21:41 (FD-R550): on main as f1686ca2c7. Reviewed twice by an independent reviewer, and looked at in pictures. The wire's mark moved, so a phone must be updated with the build that carries this. Left: no tool gives an agent what the screen shows (AFTER-284).

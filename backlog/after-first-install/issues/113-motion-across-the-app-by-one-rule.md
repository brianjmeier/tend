ID: AFTER-113
Status: todo
Type: improvement
Created: 2026-11-30
Project: upkeep
Spec: [After the first install](../spec.md)

# Motion across the app, by one rule

**Why**: 30 Nov: "have that sidebar agent add animations and transitions in general following https://github.com/emilkowalski/skills/blob/main/skills/animate/SKILL.md". Today's frame has almost no movement; the old app had some, each written by hand.

**What**: The whole app is walked by that skill: for each place a person meets (the frame, menus, sheets, confirms, toasts, asks, a board's pieces, presses, a conversation's new lines, settings' rows), decide first whether it should move at all, then why, then with the cheapest tool, moving only transform and opacity, on curves and durations kept once as tokens in the design system, with reduced motion shipped alongside. What already moves is checked against the skill's never-ship list. No motion library is added; what would need one is listed for him.

**How it is proved**: A table, one row per place walked, with its result. Tests on what can be tested (the tokens are the only numbers; reduced motion drops the movement). The movements themselves are looked at by him after the install, each with one line on what to look for.

**Ref**: FD-R249. Built after AFTER-112 on the same branch, by the same agent. The skill and its recipes are kept beside the worktrees in `animate-skill/`.

## Comments

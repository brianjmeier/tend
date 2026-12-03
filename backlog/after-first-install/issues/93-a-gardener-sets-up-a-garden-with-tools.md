ID: AFTER-93
Status: needs-triage
Status was: todo
Type: feature
Created: 2026-11-30
Project: upkeep
Spec: [After the first install](../spec.md)

# A Gardener sets up a garden with tools: its repository, its Automations, the toolkits its roles carry

**Why**: Everything the app can do, an agent can do. Today only the person can choose a garden's repository (`packages/tend/src/holding.ts:206`), turn its Automations on, or add a toolkit to a role there (`holding.ts:118`). A Home that starts one garden per project gets Gardeners in empty folders with nothing looking, and cannot fix it. No tool reports a defect of Tend either, and Upkeep is not on main.

**What**: Tools, each a proposal the person keeps or drops where the act is theirs to allow: choose a garden's repository; read and propose its Automations; read and propose the toolkits a role carries there. A Gardener is told when its garden's Automations are off without having to hold a listener. A tool to report a defect of Tend, once Upkeep is set up (UPK-496).

**How it is proved**: Tests at each tool. In the PRs test: Home sets up a project garden without the person opening Settings, but for keeping the proposals.

**Ref**: `skills-MERGED.md`, "What neither set covers"; `skills-ROUND3-audit.md` N1 to N3; `aware-MAP-REPORT.md` section 15. AFTER-91.

## Comments
2026-11-30, 03:10: one part built, with AFTER-91's stack: Home is made before a repository is chosen, its record held no folder, and the refresh that gives a Gardener its reading checkout skipped it, so Home sat in an empty folder for good and the rule that refuses a Gardener's edits never applied to it. A reading Tendy launched with no folder kept is now placed in its reading checkout, through the code that already places other Gardeners, while it has no conversation to resume; a Home that has already talked stays where it was, because a program files a conversation by its folder. So the owner's present Home is unchanged, and a new Home reads the repository once it is chosen. Left for this ticket: moving a Home that has a conversation, with its conversation; the tools to choose a repository, Automations and carried toolkits.
2026-11-30, 03:23: the Home placement is on main at `6099b1cf71`.
2026-11-30, 04:07: seen on a real program, release 0.1.21: a Home that talked before any repository was chosen, then had one chosen and its daemon restarted, resumed its conversation in the same folder and answered from its history. Tend made that folder a checkout where it stood and told Home so before the person's next words. A fresh Home with a repository chosen first ran in a checkout that holds the repository's files.

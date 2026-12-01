ID: AFTER-74
Status: done
Type: bug
Created: 2026-11-29
Project: upkeep
Spec: [After the first install](../spec.md)

# A role only a linked machine has finds where it works

**Why**: A Tendy's role is now looked up among the roles of the machine it runs on (AFTER-66), but the place that reads which kind of folder a role works in (`packages/view/src/repository.ts`, near line 61, `worksIn`) still looks among this machine's roles. For a role only the linked machine has, the Start sheet may ask for the wrong kind of place, or none.

**What**: Where a role works is read from the roles of the machine the Tendy will run on, through the same one place as the role's name.

**How it is proved**: A test through the Start sheet with a role only the linked machine lists that works in a repository: the sheet asks for a repository on that machine.

**Ref**: `/Users/brianmeier/dev/tend-worktrees/night-link-REPORT.md`, "Review fixes", what was not changed.

## Comments
2026-11-29: filed from the review fixes of AFTER-66.
2026-11-29: built (FD-R173): where a role works is read from the roles of the machine the Tendy will run on. Switching machine in the Start sheet clears the repository picked; the picker browses the machine chosen, and only that machine's path is sent. Not tried against a real linked machine with roles the Mac lacks. On `brian/next-line` (whole suite green at `aa6d8a1a41`), not on main and in no install.
2026-11-30: on main (65488b8928) with the second line, joined onto the night's other lanes: whole suite green, the seal bed green with its 29 layout rules, and looked at in a browser at the Mac's size and at 380 px (Home, the Start sheet, a started Tendy with a real ask, the bubble). In the next install.
- 2026-12-01: read against main in the audit of work built and not landed: what this ticket asks is on main, by its commits or by the behaviour in main's files. Set to done.

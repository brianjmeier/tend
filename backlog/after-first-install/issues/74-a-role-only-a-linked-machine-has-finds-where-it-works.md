ID: AFTER-74
Status: ready-for-agent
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

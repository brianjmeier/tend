ID: AFTER-38
Status: done
Type: task
Created: 2026-11-28
Project: upkeep
Spec: [After the first install](../spec.md)

# A Fixer says each step twice, on the pull request and as its standing

**Why**: A Fixer reports each step with `pr.progress`, and its role's words also tell it to set where it stands after each step. Brian, 28 Nov: "Code sets it from pr.progress", which follows his rule that no model decides where an if can.

**What**: The pull-request toolkit sets the Tendy's standing from the step `pr.progress` is given. The role's words stop asking the Fixer to set it. A standing the Fixer sets itself for something else still works.

**How it is proved**: A toolkit test: a `pr.progress` call leaves that step as the Tendy's standing. The role's words no longer mention setting it.

**Ref**: Question 41; FD-R110; `toolkits/pr/`; BNC-09.

## Comments
2026-11-28: **Ruled (28 Nov)**: "Code sets it from pr.progress".
2026-11-28: **Built** on brian/night-smalls3: `pr.progress` (`toolkits/pr/progress.ts`) sets the calling Tendy's standing to the line it reports through `tend.stand`, the call `tendy.standing` uses, and its answer says whether it did; both copies of the asking words (`roles/builder/index.ts`, `roles/fixer/index.ts`) now say to set it with `tendy.standing` "unless you reported that step with `pr.progress`, which sets it for you", so the Fixer's asking skill still equals the Builder's.
- 2026-12-01: read against main in the audit of work built and not landed: what this ticket asks is on main, by its commits or by the behaviour in main's files. Set to done.

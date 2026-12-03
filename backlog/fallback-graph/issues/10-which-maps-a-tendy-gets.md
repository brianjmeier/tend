ID: FG-10
Status: done
Status was: done (resolution by role, nearest garden, everything; daemon wiring through gardensAround)
Type: task
Created: 2026-11-27
Blocked by: FG-09
Spec: [Fallbacks are two kinds of map](../spec.md), section 7

# A map applies to roles, gardens or everything, and a role's map wins wherever it is kept

**Why**: "You can create as many maps as you want and choose what gardens or roles it applies to. Overrides apply downwards", and Fixers and Reviewers start on their own account "regardless of what garden they are on".

**What**: One Accounts map and one Models map are resolved for each Tendy from the maps kept on its garden and the gardens above: the role's map wherever kept, else the nearest garden's, else the nearest for everything; a fence a map for everything crosses passes it over. Spawn, decide, the pin offer and the "no program chosen" words use it.

**How it is proved**: a daemon test with maps kept on Home and on a garden below: a Builder in the garden gets the garden's maps, a Reviewer there gets the Reviewer map kept on Home, a Tendy in a sibling garden gets Home's map for everything; two maps for one role are refused at the write.

**Ref**: `apps/daemon/src/models/index.ts` (`ladderOf`), `routing.ts` (`servingOf`), `compose.ts` (`laddersFor`).

## Comments

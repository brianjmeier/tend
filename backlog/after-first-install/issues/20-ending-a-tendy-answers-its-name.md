ID: AFTER-20
Status: needs-triage
Status was: todo
Type: improvement
Created: 2026-11-28
Project: upkeep
Blocked by: nothing
Spec: [After the first install](../spec.md)

# Ending a Tendy answers its name

**Why**: `garden.end` answers the ended Tendy's raw id, where `garden.start` answers its name. A lead that repeats the answer to the person shows them an id.

**What**: `garden.end` answers the name, as `garden.start` does, and keeps the id only where a later call needs it.

**How it is proved**: The toolkit's test for `garden.end` reads the name in the answer; the tracer's start-and-end case still passes.

**Ref**: `/Users/brianmeier/dev/tend-worktrees/eye3-REPORT.md`, "Other things that looked wrong"; `toolkits/garden`.

## Comments

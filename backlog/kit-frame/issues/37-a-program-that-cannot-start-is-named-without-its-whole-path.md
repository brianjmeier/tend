ID: FRAME-37
Status: needs-triage
Status was: todo
Type: bug
Created: 2026-11-28
Project: kit-frame
Blocked by: nothing
Spec: [The app drawn from the kit](../spec.md)

# A program that cannot start is named without its whole path

**Why**: When a Tendy's program cannot be launched again, the line a person reads holds the program's whole path ("… did not start: Pi at /Users/…/bin/pi may not be run"). The app's rule is a name where a name exists, and the path at most once where the person needs it to tell two apart.

**What**: The sentence names the program as Settings › Programs lists it and the machine it is on. The whole path shows only in Health's row for that trouble.

**How it is proved**: A daemon test that a program made unrunnable gives a refusal naming the program and the machine with no path in it; the "Say…" row and the conversation show that sentence whole.

**Ref**: `/Users/brianmeier/dev/tend-worktrees/eye3-REPORT.md`, item 5 (shot 26).

## Comments

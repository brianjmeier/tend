ID: AFTER-225
Status: wontfix
Status was: todo
Type: task
Created: 2026-12-02
Project: upkeep
Spec: [After the first install](../spec.md)

# Safety: leftovers of the reviewers rule and the ban

**Joined into AFTER-153** (What the Safety pick fix leaves) on 4 Dec. Its items are carried there; this file stays as the record.

**Why**

Found by the independent re-read of AFTER-218 on 2 Dec; none held the
landing. The owner was told each.

**What**

1. A shell line that runs text (`bash -c`, `sh -c`, `eval`, `sudo`,
   `source`) goes to Safety's reviewer even when a rule of the person's
   allows its outer program. The reviewers rule refused them all
   outright; with it gone they are judged as before 0.1.32.
2. `tend.calls()` no longer shows a toolkit Safety's refusals with their
   reasons (the `refused()` guard can be walked around through it), and
   `safety-rules.classify`/`decisions` are looked at the same way.
3. The check that a reviewer cites the person's typed words
   (`needsWords`) is set by no rule: remove it.
4. A standing gate on a pull request is shown to the person, with a
   "Lift gate" press; today nothing shows one.

**How**

Each is inside Safety or the tend SDK; one small lane each, read
independently where it changes what Safety refuses.

**How it is proved**

A test per point at the seam it changes.

- 4 Dec: joined into AFTER-153. Brian, 4 Dec: "Merge the 16 into 9."

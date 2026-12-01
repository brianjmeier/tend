ID: AFTER-45
Status: done
Type: bug
Created: 2026-11-28
Project: upkeep
Spec: [After the first install](../spec.md)

# The repository picker's heading names the garden where it should name the machine

**Why**: The picker's list is headed "Known on Meadowsweet of the Long North Spring Bed's machine": the garden's name stands where the machine's belongs, and the machine in that case is Home's. Seen in the third look at the head strip, 28 Nov.

**What**: The heading names the machine as the strip does (its bare name), for a garden on this machine and for one on a linked machine.

**How it is proved**: A page test of the picker opened from a garden under Home: the heading names the machine and not the garden; the same for a garden hosted on a linked machine.

**Ref**: `/Users/brianmeier/dev/tend-worktrees/eye8-REPORT.md`, "Other"; `apps/app/src/kit/folder-picker.tsx` and where the head strip hands it its words.

## Comments
2026-11-28: filed from the third look at the head strip; not held for the first install.
2026-11-29: built on brian/night-smalls2: the repository picker, Start a Tendy's folders and every folder picker in Settings (Home and each garden) head their known folders with the machine as the strip names it, "Home's machine" or a linked machine's bare name such as "devbox", never the garden's name.
- 2026-12-01: read against main in the audit of work built and not landed: what this ticket asks is on main, by its commits or by the behaviour in main's files. Set to done.

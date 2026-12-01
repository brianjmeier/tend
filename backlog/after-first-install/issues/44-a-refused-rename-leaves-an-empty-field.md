ID: AFTER-44
Status: done
Type: bug
Created: 2026-11-28
Project: upkeep
Spec: [After the first install](../spec.md)

# A refused rename leaves an empty field where the garden's name was

**Why**: In the head strip, a rename that is refused (an empty name, only spaces, a name already taken) keeps the field open with its red refusal. After the person clicks elsewhere the strip still shows a small empty box and the refusal, and the garden's name is drawn nowhere in it. Seen in the third look at the head strip, 28 Nov.

**What**: When the field loses focus after a refused rename, it closes and the strip shows the garden's name as it was. The refusal has been read; it goes with the field. Focus stays where the person went.

**How it is proved**: A page test: rename to an empty name, click the composer; the strip shows the old name, no field and no refusal, and the composer has focus.

**Ref**: `/Users/brianmeier/dev/tend-worktrees/eye8-REPORT.md`, "Other"; `apps/app/src/descriptions/parts/head/name-in-place.tsx`.

## Comments
2026-11-28: filed from the third look at the head strip; not held for the first install.
2026-11-29: built on brian/night-smalls2 (carried from brian/night-smalla, checked on today's base): a rename refused after its field was left closes the field on the name as it was; refused with the focus still in it, the field stays open with the daemon's words.
- 2026-12-01: read against main in the audit of work built and not landed: what this ticket asks is on main, by its commits or by the behaviour in main's files. Set to done.

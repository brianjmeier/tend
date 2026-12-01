ID: AFTER-21
Status: done
Type: improvement
Created: 2026-11-28
Project: upkeep
Blocked by: nothing
Spec: [After the first install](../spec.md)

# An Accounts map may have a space in its name

**Why**: A map named "Meadow accounts" is refused with "use 1 to 128 letters, digits, '.', '_', ':' or '-'". A person names things with spaces.

**What**: A map's name may hold spaces between words; what the daemon uses as its key is derived from it if a key must stay without spaces. Names that differ only by spacing are refused in words.

**How it is proved**: A settings test that a name with a space is kept and shown as typed, and that a second map differing only by spaces is refused.

**Ref**: `/Users/brianmeier/dev/tend-worktrees/eye3-REPORT.md`, "Other things that looked wrong"; `apps/app/src/settings/accounts.tsx`.

## Comments
2026-11-28: allowed spaces between words in `LadderName` (`packages/protocol/src/ids.ts`), added `mapNameKey`/`duplicateMap` in `packages/protocol/src/fallback-maps.ts`, and enforced spacing-clash refusals in `apps/daemon/src/models/ladders.ts` and `apps/app/src/settings/fallbacks.tsx`. Updated the `"work map"` invalid-name expectation in `apps/app/src/settings/fallbacks.test.tsx` to `"work/map"`.
2026-11-28: a phone, an app or a linked machine on an older build refuses the whole listing or the whole settings write for a garden whose map name holds a space, until all three run this build; every install puts the Mac, the linked machine and the phone on one build. A name now takes one space between words: a doubled space is refused, and the refusal shows the name as typed.
- 2026-12-01: read against main in the audit of work built and not landed: what this ticket asks is on main, by its commits or by the behaviour in main's files. Set to done.

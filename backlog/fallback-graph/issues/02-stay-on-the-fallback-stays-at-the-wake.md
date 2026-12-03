ID: FG-02
Status: done
Status was: done (built on brian/fallback-graph; its one-map shape is replaced by FG-08 to FG-12)
Type: bug
Created: 2026-11-27
Blocked by: FG-01, the owner's yes
Spec: [Fallbacks as a map you connect by hand](../spec.md), finding 1

# "Stay on the fallback" stays at the reset's wake too

**Why**: A ladder set to "Stay on the fallback" goes back anyway when the account it left resets, because the wake Tend sets for that reset climbs whatever the rule says.

**What**: On a wake, a Tendy that stands on a free card comes back only if the line it arrived by says `whenFree`, as at the end of a turn. The translation is unchanged (`stays` for "Stay on the fallback"), so a kept ladder now does what its words say. The wake on a spent card still walks on.

**How it is proved**: in `routing.test.ts`, a Tendy moved 1 → 2 on a ladder that stays on the fallback stays on 2 at the wake after 1 resets; one that goes back climbs. The oracle of FG-01 takes the same fix in the same commit, so the comparison keeps holding.

**Ref**: `apps/daemon/src/tendies/routing.ts` (`landed` sets the wake), `models/routing.ts` (`decide`, the wake).

## Comments

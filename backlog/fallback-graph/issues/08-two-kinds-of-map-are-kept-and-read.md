ID: FG-08
Status: ready-for-agent
Type: task
Created: 2026-11-27
Blocked by: none
Spec: [Fallbacks are two kinds of map](../spec.md), sections 1, 2, 3 and 8

# Fallbacks are kept as Accounts maps and Models maps, and everything kept before still reads

**Why**: The owner drew two maps, not one map of configurations, and an agent writes settings through `settings.write`, so the kept shape comes before the walk and the editor.

**What**: Protocol gains `AccountsMap`, `ModelsMap`, `Applies`, `ModelTarget`, the account conditions and `security-blocker`, their codecs and every refusal in section 2 (two maps of one kind applying to the same role, garden or everything included). A window reads as five-hour, weekly, budget or usage in one place. Each adapter declares the limits it can report beside its models. Old items read: a ladder, a map kept with `back`, and a one-map item each become an Accounts map and a Models map by section 8, and `exactly(ladder)` says whether a ladder is in the exact class and, if not, why. Nothing reads the new shape from `models.ladders` yet: the daemon and the editor keep the one-map shape until FG-09 and FG-11, so this slice ships on its own.

**How it is proved**: `fallbacks.test.ts` translates a ladder of distinct accounts, one with a refusal route on the same account and one on another account, set-up's `main`, and each inexact kind, to the expected two maps; each malformed map is refused with its words. `ladders.test.ts` refuses an old-shape write. Each adapter's limits are tested against the windows its translate test already reads.

**Ref**: `packages/protocol/src/fallbacks.ts`, `facts.ts`, `packages/programs/src/*/index.ts`, `apps/daemon/src/models/ladders.ts`.

## Comments

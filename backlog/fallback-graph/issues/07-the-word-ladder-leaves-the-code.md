ID: FG-07
Status: needs-info
Type: task
Created: 2026-11-27
Blocked by: FG-12, the owner's choice of words
Spec: [Fallbacks are two kinds of map](../spec.md), "The owner's to decide"

# The window says "fallback map", and the code says what it is

**Why**: A map is not a ladder; one thing with two words is something every reader has to learn.

**What**: With choice B (the lean): the window's words are "Fallbacks" and "fallback map" everywhere (Settings, the route picker's pin offer, the phone, refusal words in `models/index.ts` and `retry.ts`), and the code renames `Ladder` → `FallbackMap`, `ladders.ts` → `fallbacks.ts` and their helpers. `models.ladders`, `LadderName` and `PinnedOn.kind: "ladder"` stay. With C: also the id `models.fallbacks` and the pin kind `map`, the old ones read once and written new, the phone built in the same install.

**How it is proved**: the suites that name ladders pass under the new words; `rg -i ladder apps packages` finds only the kept id and wire names (B) or nothing but the read-old (C). With C, a settings store and a Tendy part written before read under the new id.

**Ref**: the 57 files `rg -il ladder apps packages` lists today.

## Comments

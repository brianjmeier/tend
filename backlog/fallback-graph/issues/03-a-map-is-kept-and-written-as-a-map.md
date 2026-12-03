ID: FG-03
Status: done
Status was: done (built on brian/fallback-graph; its one-map shape is replaced by FG-08 to FG-12)
Type: task
Created: 2026-11-27
Blocked by: FG-01
Spec: [Fallbacks as a map you connect by hand](../spec.md)

# `models.ladders` takes a map, and a Tendy comes back the way it came

**Why**: The owner's conditions are not linear, and an agent sets settings through `settings.write`, so a map has to be kept and written as a map before it is drawn.

**What**: The setting reads both shapes and takes a map on write; every refusal in the spec comes back in words naming the card or line (two cards with one id, a line to a card the map lacks, a line to its own card, a missing start, a repeated line, a place that is not a whole number ≥ 0, a program not under Programs). `LADDERS_LIST`'s fields become name, start, cards, lines, serves. The Tendy's kept part gains `came` (the cards it came by; null for a part written before, read as the first path), recorded on every move, so a card with two ways in returns the way it came. A kept item that does not read is listed with its refusal instead of dropped.

**How it is proved**: `ladders.test.ts` reads a kept ladder and a map, and refuses each malformed map with its words. A daemon test writes a map through `settings.write` with A → B on `rate-limited` and A → C on `spent`, and the fake program's 429 moves a Tendy to B and its usage limit to C; with C → B on `spent`, a Tendy moved A → C → B comes back to C at B's end of turn while A is still spent and C is free, which the first path (A → B) would not know. `index.test.ts` reads a kept part without `came`.

**Ref**: `apps/daemon/src/models/ladders.ts`, `models/index.ts` (`KeptTendy`, `moved`), `settings/tend.ts:220`, `compose.ts:126`.

## Comments

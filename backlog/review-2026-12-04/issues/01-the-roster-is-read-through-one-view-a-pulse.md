ID: REV-01
Status: needs-triage
Type: improvement
Created: 2026-12-04
Project: upkeep
Spec: [Review of 4 December 2026](../README.md)

# Roster reads go through one indexed view a pulse, once measured

**Why**: Compose asks about one Tendy by building the whole roster and scanning it (22 `roster.roster()` calls and about 12 `getTendy(showing.roster(), …)` at 778123d), and every entry decodes its state; `TendyLookup.get` (`apps/daemon/src/runtime/ports.ts`) scans the same way. The 4 Dec architecture review proposed one O(1) view rebuilt per pulse. The debate ruled it a ticket: FD-R552/553 and AFTER-282 say measure first, a stale memo is a correctness risk while `launching`/`relaunching` sit outside the record, and sorting the call sites into here and shown would change what some callers see (for example `standing` in `compose.ts`).

**What**: Measure a pulse's roster cost on a garden of realistic size first. Only if it shows, build the view with `touched()` as its one invalidation, and settle here-versus-shown per call site as a product question.

**How it is proved**: A timing of the pulse before and after, the run count and spread kept with it; the existing compose and tendies suites green.

**Ref**: [Candidate 5](../evidence/architecture-candidates.md), [debate verdict](../evidence/debate-verdict.md).

## Comments

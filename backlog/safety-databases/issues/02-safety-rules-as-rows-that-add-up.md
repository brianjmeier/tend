ID: SAFE-02
Status: in-review
Type: task
Created: 2026-11-27
Project: upkeep
Blocked by: the first install being tested, and Brian's word (FD-R38)
Spec: [Safety and Databases: what the old app had and the new lacks](../gaps.md)

# Safety rules are rows that add up

**Why**: The rules are raw JSON in Settings. Asked what a garden's own rules should mean, Brian ruled "Rows that add up" (FD-R36).

**What**: The rules are kept as rows of kind, tier and pattern, shown by the list Settings already has. Home's rules always apply and a garden's rows add to them. The old object is still read at the one place rules are decoded; a value saved from then on is written as rows.

**How it is proved**: The same calls are judged the same against an old object and against its rows; a garden with rows adds to Home's and no longer replaces them; the report says which tier wins when both match.

**Ref**: `toolkits/safety-rules/rules.ts` (`decodeRules`, `stricter`), `apps/daemon/src/settings/index.ts` (`itemsOf`).

## Comments
- 2026-11-28: built on brian/night-settings. The rules are a list of rows (Calls, Then, Pattern) in Settings; a value kept as one object reads as one row where it was kept. Layers are judged Home first: a garden row decides only what Home leaves unmatched or makes it stricter, and when both match the stricter tier wins, Home's at a tie. Tend's SDK gains items(id), a list setting's items with where each was chosen.
- 2026-11-28 (review fixes): rules kept as one object show as the rows they mean; on a garden they replace Home's, as before, until saved again there (Settings says so in one sentence), after which the garden's rows add to Home's.
- 2026-11-28 (second review fixes): a far listing with no items (a machine on main) reads the rules from its value, so Home's rules still judge there; a garden on the older object says it replaces Home's today and that once saved Home's apply too, in Settings and in the save's answer; rules that cannot be read show one sentence and a Remove press, never JSON; a non-object rule says what was found.

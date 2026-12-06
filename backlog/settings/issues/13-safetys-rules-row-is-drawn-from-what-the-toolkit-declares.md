ID: SET-13
Status: needs-triage
Type: task
Created: 2026-12-06
Project: settings
Blocked by: SET-10
Spec: [Settings](../spec.md)

# Safety's rules row is drawn from what its toolkit declares, not from its id

**Why**: Review of [SET-10](10-a-settings-control-is-chosen-by-its-declared-kind.md), 6 Dec: the shared list row still asks whether a setting is `safety-rules.rules`. `ListRow` (`apps/app/src/settings/declared.tsx`) checks `SAFETY_RULES` (`apps/app/src/settings/safety-row.tsx`) to draw the Import press under Home's rules and the line "These rules add to Home's and cannot loosen them" in a garden. The app also imports `toolkits/safety-rules/rules` to read an imported file. That is one toolkit's knowledge inside the control every list setting uses, the leaf conditional SET-10 set out to remove.

**What**: No setting row asks for a setting's id. Safety's rules still offer Import at Home and still say in a garden that they add to the rules above and cannot loosen them. A toolkit's list says what its row adds, so another toolkit could do the same.

**How**: Bring Brian the options before building:

- The safety-rules toolkit draws the row as a component of its own, which the settings row draws for that setting.
- The list declaration carries what the row adds: an import that reads a file, and the words for items that add to those above. This adds a required field to `ListControl` (`packages/protocol/src/settings.ts`) and to every list declared today.

**How it is proved**:

- `grep` for `SAFETY_RULES` and `safety-rules` under `apps/app/src/settings/` and `apps/app/src/descriptions/parts/` finds nothing.
- The tests of `settings-page.test.tsx` for importing rules and for a garden's rules adding to Home's still pass.
- Each test under 2 s.

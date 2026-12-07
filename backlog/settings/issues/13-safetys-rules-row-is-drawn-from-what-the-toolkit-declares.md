ID: SET-13
Status: needs-info
Type: task
Created: 2026-12-06
Project: settings
Blocked by: SET-10
Spec: [Settings](../spec.md)

# Safety's rules row is drawn from what its toolkit declares, not from its id

**Why**: Review of [SET-10](10-a-settings-control-is-chosen-by-its-declared-kind.md), 6 Dec: the shared list row still asks whether a setting is `safety-rules.rules`. `ListRow` (`apps/app/src/settings/declared.tsx`) checks `SAFETY_RULES` (`apps/app/src/settings/safety-row.tsx`) to draw the Import press under Home's rules and the line "These rules add to Home's and cannot loosen them" in a garden. The app also imports `toolkits/safety-rules/rules` to read an imported file. That is one toolkit's knowledge inside the control every list setting uses, the leaf conditional SET-10 set out to remove.

**What**: No setting row asks for a setting's id. Safety's rules still offer Import at Home and still say in a garden that they add to the rules above and cannot loosen them. A toolkit's list says what its row adds, so another toolkit could do the same.

**How**: Brian ruled on 7 Dec, of the two options this ticket listed: "The safety-rules toolkit draws the row as a component of its own, which the settings row draws for that setting." The other option, a list declaration carrying an import and the words for items that add up, is dropped.

- The safety-rules toolkit (`toolkits/safety-rules/index.ts`) declares a component for its `rules` setting that draws what the row adds: at Home, Import rules from a file with what the picked file holds, the rules that allow every call of what they name, and the press that writes it; in a garden whose rules are rows, "These rules add to <the place above>'s and cannot loosen them".
- `SettingRow`'s inside draws a setting's own component when its toolkit declares one, for any setting, and no setting or toolkit id is named under `apps/app/src/settings/` or `apps/app/src/descriptions/parts/`.
- Subtract: `SAFETY_RULES` and `addsToWords` (`apps/app/src/settings/safety-row.tsx`), `addsToLine` and the Import branch in `ListRow` (`apps/app/src/settings/declared.tsx`), and `apps/app/src/settings/import-rules.tsx` with its import of `toolkits/safety-rules/rules`: the app imports nothing from `toolkits/safety-rules`.
- Open before building, see the comment of 7 Dec: today no toolkit component can draw in a setting row, so how the toolkit's component draws is Brian's to pick.

**How it is proved**:

- `grep` for `SAFETY_RULES` and `safety-rules` under `apps/app/src/settings/` and `apps/app/src/descriptions/parts/` finds nothing, and nothing under `apps/app/src/` outside its tests imports from `toolkits/` (today only `apps/app/src/settings/import-rules.tsx` does).
- A test in `settingrow.test.tsx` gives a made-up second toolkit a component for one of its settings, and `SettingRow` draws it under that setting's control, so the seam is any setting's, not Safety's.
- The tests of `settings-page.test.tsx` for importing rules and for a garden's rules adding to Home's still pass.
- The tests written on 7 Dec against the code before this ticket still pass, so the import keeps the row's own save: on a board, importing Home's rules asks first naming the rules and Home, Change writes them once and Cancel writes nothing, and a garden's rules there say they add to Home's (`settingrow/on-a-board.test.tsx`); on a Tendy's proposals card, importing on Home's held rules writes nothing and asks nothing, and Change sends the imported rules as the person's edit (`settingrow/held.test.tsx`).
- Each test under 2 s.

## Comments

- 2026-12-07: Brian's ruling is recorded above. Not built: the ruled option needs a way for a toolkit's component to draw in a setting row, and none exists. A toolkit's `components` (`packages/tend/src/toolkit.ts`) are boards: regions bound to sources it publishes, each drawn by one of the core shapes (`COMPONENTS` in `packages/protocol/src/garden-template.ts`), plus an optional OpenUI `template` a started garden shows until its Tendy writes one. A press in them calls one of the toolkit's tools with typed text fields (`boards.press`). A toolkit ships no app code, and the Settings page is no board. The import needs Safety's own code run on the file the person picked (`decodeRules`, `olderRows`, the counts by tier, which rules allow every call and the fold's order), and the line in a garden needs the name of the place above. Two ways, for Brian:
  1. Lean. The toolkit's code draws the row. A toolkit declares, for one of its settings, a drawing that takes `(tend, { garden, picked })`, the shape of a publish's `read(tend, params)`, and answers a description in OpenUI Lang; it reads Home's rules and the name of the place above through `tend` itself, so the SDK learns nothing of Safety. The daemon answers a new `settings.drawn {garden, id, picked}` by calling it, and `SettingRow` draws the description under the setting's own control. Picking a file sends its text back for a new drawing. The drawing's write press calls no procedure: it hands the value it names to the row it is drawn in, which saves it through its own save, as the Import press does today. So on the page it writes at once, on a board it asks first because the rules are critical, and on a proposals card it changes the held row and writes nothing until Change. New: that declaration in the SDK (beside `refuses` and `older` on a setting, or as a component of the setting's own name), the procedure, and two generic kit parts, a file pick and a press that saves on the row around it. The import's words and the tests of `settings-page.test.tsx` stay as they are.
  2. A fixed OpenUI template on the toolkit's component, built from generic kit parts, with the daemon checking the picked file through the `refuses` and `older` the setting already declares. No toolkit code runs while drawing, but the preview becomes generic: counts by the tier field's option words, and no list of the rules that allow every call, so the import tests' words change.
  3. Reuse what a toolkit already draws with. The component is named by the setting's own id (`safety-rules.rules` is already a valid `ComponentId`, so the setting needs no new field). It draws from a source the toolkit publishes with params `[garden]`, whose `read(tend, params)` gives the place above and Home's count, and Import is a press on one of the toolkit's tools that runs `decodeRules` and `olderRows`. Nothing new is declared, but two gaps stay: no kit part reads a picked file into a press's input, and `boards.press` is addressed to a board (`board: subject`), which the Settings page is not. A tool's press would also write as the tool, not through the row's save, so the ask first on a board and the held row on a proposals card would need the press to hand its value back to the row as in 1. The choice is between closing those gaps and option 1's new mechanism.

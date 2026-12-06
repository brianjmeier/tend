ID: SET-03
Status: in-review
Type: task
Created: 2026-12-05
Project: settings
Blocked by: SET-02
Spec: [Settings](../spec.md)

# A setting's row and a garden's settings are kit parts, and the Gardens section is drawn from them

**Why**: Brian, 5 Dec: after the page, "migrate every part to a kit component on the OpenUI renderer". The rows are the heart of the page, the board and the review, so they go first. The render layer's rule: which parts make up a screen is always a description (`backlog/render-layer/spec.md`). This slice makes the two parts and draws today's controls through them; [SET-10](10-a-settings-control-is-chosen-by-its-declared-kind.md) then chooses the controls by kind.

**What**: Two kit parts, written in descriptions:

- `SettingRow(garden, id)`: one setting under its label with the control it has today. A press writes at once. A row whose garden is not the board's own names its garden.
- `GardenSettings(garden, shows)`: `garden` is a garden id or `home`; `shows` is `"set here"` or `"all"`. It draws a `SettingRow` per setting, grouped under "Tend" then each toolkit's name, with "set here" and "as Home" from SET-02. Any other set of settings is `SettingRow`s in a `Card`.

The Gardens section of the page draws Home as `GardenSettings("home", "all")` and the opened garden as `GardenSettings(<id>, "set here")`. Nothing a person sees changes from SET-02.

**How**:

- Declarations in `packages/kit/src/parts/settingrow/` and `packages/kit/src/parts/gardensettings/`, each with its signature at the current `KIT_VERSION` and a sample, as the kit README's "Adding a part" says. Both join `GARDEN_PARTS` in `packages/kit/src/kit.ts`.
- New `Presses` questions in `apps/app/src/descriptions/acts.ts`: `readSettings {garden}` and `changeSettings {garden, changes}`, answered in `apps/app/src/answers.ts` from `settings.list`/`tendies.settings` and `settings.change` through the app client, in `kitAnswers` (`apps/app/src/kit-page/kit-page.tsx`) and in `noted` (`apps/app/test-support/descriptions/seen-live.tsx`).
- One reading per garden for the whole drawn description: the settings port holds one reader keyed by garden, and every `GardenSettings` and `SettingRow` showing that garden shares it. It asks again when the live stream moves, as `use-archive.ts` does, and keeps the stale-read guard and optimistic edits of `apps/app/src/settings/use-declared.ts` and `edits.ts`.
- The part's inside draws today's `SettingAt` (`apps/app/src/settings/declared.tsx`), its `Place` built inside the part from the port. Fallbacks stay the canvas (`FallbackMaps`, `apps/app/src/settings/fallbacks.tsx`) as today.
- Subtract: `DeclaredSettings` in `declared.tsx`, as the Gardens section draws the parts instead.

**How it is proved**:

- `drawnLiveCalling('root = Stack("stack", [SettingRow("home", "gate.safety")])', …)` draws Safety's two choices; pressing one asks `settings.change` with `{garden, changes: [{id, value, was}]}`.
- A `GardenSettings(<garden>, "set here")` over a fake listing where the garden holds two settings draws two rows and "N more as Home".
- A page of 40 rows, some in a `GardenSettings` and some standing alone, asks `tendies.settings` once for their garden.
- The kit page draws both samples; `bun run test:seal` passes at 360 and 200 px.
- The tests of `settings-page.test.tsx` "writing, per control" and "list" pass against the parts. Each test under 2 s.

**Ref**: [SET-10](10-a-settings-control-is-chosen-by-its-declared-kind.md) takes the controls, FRAME-34 and FRAME-42.

## Comments

- 2026-12-06: built. `SettingRow(garden, id)` and `GardenSettings(garden, shows)` are garden parts at kit version 5 with samples, drawn by `parts/settingrow/settingrow.tsx` and `parts/gardensettings/gardensettings.tsx`; `garden` is `home` or a garden's id, and one that names no garden is said in place of the part. `Presses` gains `readSettings {garden}` (answered by `settings.list` for Home, `tendies.settings` otherwise) and `changeSettings {garden, changes}` (answered by `settings.change`), in `answersOn`, `kitAnswers` and `noted`; the kit page reads `settingsFixture` from `packages/view/src/fake.ts`. `settingsReaders` (`apps/app/src/settings/readers.ts`) holds one reader per garden with the stale-read guard and optimistic edits `useDeclared` had; `SettingsHere` makes one per drawn description from its presses, and it asks again only when the live data it is read for moves, so forty rows of one garden ask once. The parts draw today's `SettingAt` and the Fallbacks canvas, their `Place` built in `parts/settings/places.ts` from the settings port's call, or with nothing reached where the port is none (a board, the kit page). A row whose garden is not the board's own names it above the row. The Gardens section draws Home as `GardenSettingsAt(home, "all")` and the opened garden as `GardenSettingsAt(<id>, "set here")` through the page's own readers, which also hold Home's secrets for the Secrets section. `DeclaredSettings` is gone from `declared.tsx`; its grouping is `SettingGroups` in the GardenSettings drawing, which the Machines and Secrets sections still draw until SET-04 and SET-10 make them parts. Tests: `settingrow.test.tsx` (Safety's two choices and the `settings.change` a press asks; a row names a garden that is not the board's own; forty rows ask `tendies.settings` once; a garden that names no garden), `gardensettings.test.tsx` (two rows set here and "2 more as Home", which lists the rest; all, under the garden's name), the kit's part tests; `settings-page.test.tsx` passes against the parts, with the Home headings test reading the reviewers' heading in the section beside Home's settings; the kit page tests read the kit's own line, since a sample's reading line is a status too. `bun run test:seal` passes with both samples at 360 and 200 px.
- 2026-12-06: review fixes. The page reads through the readers `SettingsHere` hands in, as every part does, so a page and a `SettingRow` of the same garden share one reading and one press; its place facts come from `FromLive`, and it reads again when the live data moves. `useDeclared` is a thin hook over the same store (`settingsStore` in `readers.ts`), which holds the stale-read guard, the edits, the notes and giving a secret once. `GardenSettings` redrawn with the other `shows` draws what it now says. The place calls still come from the port's `call`, the remainder SET-04 takes with `sectionCallsOf`.

ID: SET-03
Status: ready-for-agent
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

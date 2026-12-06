ID: SET-02
Status: in-review
Type: feature
Created: 2026-12-05
Project: settings
Blocked by: SET-01
Spec: [Settings](../spec.md)

# A garden lists only what it sets itself, the rest reads "as Home", and it opens from a gear in its header

**Why**: Brian, 5 Dec: a garden lists only the settings that differ from Home, "set here"; the rest reads "as Home". This replaces each row's "Set here" and "Use the default". The dropdown of about 30 gardens goes; a garden's settings open from a gear in its header and by asking its Tendy.

**What**:

- Under Gardens, Home lists every setting. The garden the page was opened for lists only the settings it holds itself, each marked "set here", then one press, "N more as Home", that lists the rest. A row the garden does not hold reads "as Home", or "as <garden>" when a garden in between holds it.
- Choosing, in a garden, the value it would take anyway clears the garden's own value: the row reads "as Home" again. There is no "Use the default" or "Use what is above" press. The repository works the same way.
- A list setting in a garden marks its own items "set here" and the items from above "as Home"; removing the last own item makes the row "as Home".
- The garden dropdown is gone. A gear press with no words sits in every garden's header and opens Settings at Gardens with that garden shown. The "Open settings" press with words leaves the strip.
- A garden on a machine not heard from says so once, at the top of its listing.

**How**:

- Delete `GardenPicker`, the picked state and `gardenOf`/`gardenSection` in `apps/app/src/descriptions/parts/settings/settings-page.tsx`. The garden shown is the one in `opensOn` (`apps/app/src/descriptions/settings-port.tsx`), set by the `{kind:"settings", garden}` act (`packages/view/src/index.ts`) the gear sends.
- The gear goes in the garden header drawing, `apps/app/src/descriptions/parts/head/head.tsx`, with the `settings` icon; remove the press from `apps/app/src/descriptions/parts/strips/strips.tsx`.
- In `apps/app/src/settings/declared.tsx`, delete `fromWords` and the back press in `SettingRow`; the row's mark is "set here" when `from` is chosen at this garden, and "as <name of above>" otherwise. Filtering to own rows uses `from` and `isHere` (`apps/app/src/settings/edits.ts`).
- The value from above on the wire: `above` on `ListedSetting` is only where the value would come from, and `default` is the declared default, so `ListedSetting` (`packages/protocol/src/settings.ts`) gains `aboveValue: Json`, the value the garden would take without its own. `listedOne` in `apps/daemon/src/settings/index.ts` fills it from `walked(...).value` beside `aboveOf`; `listedHere` and a secret fill it with `null`. Update the protocol fixtures that hold a listed setting.
- The way back: when the value picked equals `aboveValue`, write `null`, which clears the garden's own value (`writeOne` in `apps/daemon/src/settings/index.ts`). For the repository, `repositoryBackOf`/`backWords` in `packages/view/src/repository.ts` go.
- Machine rows under Machines carry no mark: delete the "Set on this machine" words.
- Subtract: the provenance tests at `apps/app/src/settings/settings-page.test.tsx` ("a garden's settings", "Use the default"), `apps/app/src/settings/list-items.test.tsx` ("Set here" words) and `apps/app/src/shipped/settings.test.tsx` (garden picked, Escape in the garden menu, repository way back) are rewritten to the new words.

**How it is proved**:

- A garden holding Safety itself lists one row, "Safety · set here", and "N more as Home"; pressing that lists the rest, each "as Home".
- In a garden inside a garden that holds Automations, the Automations row reads "as <that garden>".
- A daemon test: a garden under a garden that holds Automations lists Automations with `aboveValue` equal to that garden's value, not the declared default.
- Picking Home's value on a garden's own row writes `{id, value: null}` through `settings.change`, and the row then reads "as Home".
- The gear in a garden's header opens Settings at Gardens with that garden; no menu of gardens is drawn anywhere on the page.
- Each test under 2 s. The design look at wide, narrow and phone.

**Ref**: Step 1 of [the flow](../prototype/settings-flow.html). Open with Brian: [GDN-16](../../gardens/issues/16-a-tendy-that-heads-a-garden-reads-the-settings-of-the-garden-above.md), which garden's settings hold for the Tendy heading it.

## Comments

- 2026-12-06: built. `ListedSetting` carries `aboveValue`, the value a garden takes without its own: `listedOne` fills it from the same walk as `above` (`aboveOf` now gives the whole read), a secret and `listedHere` give `null`; the protocol fixtures carry it. In `declared.tsx`, `fromWords` and the back press go; `markOf` marks a row `set here` when chosen at its garden, `as <garden>` when a garden above holds it, `as Home` at the default in a garden, and nothing at Home's default, on a machine's own rows, or on a garden not heard from. `Place` loses `repositoryBack` and gains `marks: "home" | "garden" | "machine"`. A pick equal to `aboveValue` writes `null` (`editOf` in `edits.ts`), and removing a list's last own item writes `null` (`ownEdit`), so the row reads as Home again; the repository works the same, and `backWords`/`repositoryBackOf` are gone from `packages/view/src/repository.ts`. `SourceMark` lost its press. In `settings-page.tsx`, `GardenPicker` and the picked state go: the garden shown is the one `opensOn` names; it lists the rows it holds, headed by its name with "N more as Home" that lists the rest, keeps a row it held listed after it is cleared, and says once at the top when its machine is not heard from. The gear (`settings` glyph, named "<garden>'s settings") sits in every garden's header cluster before More, folding into More when narrow; Strips loses Open settings. Tests: daemon `aboveValue` from the garden above; protocol codec; `settings-page.test.tsx` (one own row and "2 more as Home", `as builder 1`, picking Home's value writes `{id, value: null}` and reads as Home, no Use press, unheard said once, last list item clears); `head.test.tsx` (gear order, glyph, act, absent without settings); `shipped/settings.test.tsx` and `garden-app.test.tsx` (the gear opens Gardens with that garden, no menu of gardens). The look was taken on a scratch harness at 1280, 720 and 390 px. Under the garden's own heading the Tend group still reads "Tend"; SET-03 makes the garden's rows one part.

ID: SET-04
Status: ready-for-agent
Type: task
Created: 2026-12-05
Project: settings
Blocked by: SET-10
Spec: [Settings](../spec.md)

# The Settings page is a description of section parts

**Why**: Brian, 5 Dec: every part of the page becomes a kit component on the OpenUI renderer, so a Tendy can later draw the same ones. Today Settings ships as one part, `Settings("Settings")`, over a hand-written React page (`apps/app/src/shipped/settings.ts`, RENDER-05). This slice ships the page as sections; [SET-11](11-the-settings-port-carries-no-raw-call-and-the-opaque-settings-part-is-gone.md) then takes the raw call and the opaque part away.

**What**: The shipped page reads:

```
root = SettingsPage([signins, secrets, gardens, machines, phone, look, updates])
signins = SignInsSection()
secrets = SecretsSection()
gardens = GardensSection()
machines = MachinesSection()
phone = PhoneSection()
look = LookSection()
updates = UpdatesSection()
```

`SettingsPage` draws the sections it holds in a column and builds its rail from them. The page looks and works as after SET-02.

**How**:

- One folder per part under `packages/kit/src/parts/`, each with signature and sample, all in `GARDEN_PARTS`.
- Drawings under `apps/app/src/descriptions/parts/<folder>/`, added to `DRAWINGS` in `apps/app/src/descriptions/drawn.tsx`. Each is the inside it already has: `AccountsSection` (`apps/app/src/descriptions/parts/settings/accounts.tsx`), the secret rows, `GardenSettings` from SET-03, `MachinesSection` from `settings-page.tsx` with the rows SET-10 moved into it, `PhoneSection` (`apps/app/src/settings/phone-section.tsx`), `KeyboardSection` with appearance and the overlay, and `UpdateSettings` (`apps/app/src/updates/update-settings.tsx`). Until SET-11 they read the settings port's raw `call` as `settings-page.tsx` does today.
- The rail: `SettingsPage`'s drawing reads its children with `kept` (`apps/app/src/descriptions/parts/drawing.tsx`), as `DrawnTabs` does (`apps/app/src/descriptions/parts/tabs/tabs.tsx`), and one table in the drawing maps each section part to its word and icon. A child that is not a section part is drawn in the column with no rail entry.
- `apps/app/src/shipped/settings.ts` holds the text above.
- Tests: `drawnShipped` (`apps/app/test-support/descriptions/seen-live.tsx`) always draws with `UNSCRIPTED` and `NO_SETTINGS`, so add `drawnShippedCalling(text, data, call, settings)` beside it, taking a fake daemon's call and a settings port.

**How it is proved**:

- `apps/app/src/shipped/shipped.test.ts` reads the new settings text with no problems.
- `drawnShippedCalling` of the shipped settings text draws seven section headings and a rail of seven presses on its first draw; the rail's Secrets press carries the key icon and Sign-ins the person icon.
- A `SettingsPage` holding only `SecretsSection()` and `UpdatesSection()` draws a rail of those two.
- Every row of `apps/app/src/settings/inventory.test.tsx` is still read and set on the page.
- The kit page draws each sample. Each test under 2 s. The design look at wide, narrow and phone, dark and light.

**Ref**: [RENDER-05](../../render-layer/issues/05-shipped-screens.md) (its Settings half), `packages/kit/README.md` "Adding a part".

## Comments

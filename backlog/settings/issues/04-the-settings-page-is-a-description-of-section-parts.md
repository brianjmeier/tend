ID: SET-04
Status: in-review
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

- 2026-12-06: built. `SettingsPage(children)` and the seven section parts `SignInsSection()`, `SecretsSection()`, `GardensSection()`, `MachinesSection()`, `PhoneSection()`, `LookSection()` and `UpdatesSection()` are garden parts at kit version 5, each with its signature, sample and kit test. `apps/app/src/shipped/settings.ts` ships the seven sections in a `SettingsPage`, inside `Stack("stack", [...])` because a description's root is always a Stack. The `SettingsPage` drawing (`apps/app/src/descriptions/parts/settingspage/settingspage.tsx`) holds the one table from each section part to its kind, word and icon; it reads its children with `kept`, draws them all in the column with `held`, and builds the rail from the section parts among them, so any other child is drawn with no rail entry. It also took the frame, the rail and the scroll-and-reopen logic from `settings-page.tsx` (`SectionedPage`, `SettingsFrame`, and `OwnSettings` on a phone). Each section drawing draws its heading and the inside it already had, reading the port's raw `call` through `InSettings` (`parts/settings/opened.tsx`) until SET-11; where the port is none each says once where Tend's settings open. The old `SettingsPage` component and the `Settings` part draw from the same section bodies until SET-11 removes them. Updates stays out of the page and its rail where Tend does not update itself, as before. The kit page has no settings port, so it draws the nine settings parts as that one line, exempted as `Settings` was. `drawnShippedCalling(text, data, call, settings)` sits beside `drawnShipped`. Tests: `parts/settingspage/settingspage.test.tsx` (seven headings and a rail of seven on the first draw, Secrets with the key glyph and Sign-ins with the person; Secrets, a Text and Updates draw a rail of two; no port draws the one line and asks nothing; the Gardens section and a `SettingRow` of Home read Home once, moved from the deleted `parts/settings/settings.test.tsx`) and the kit's part tests; `shipped/settings.test.tsx`, `settings/inventory.test.tsx` and the other `SettingsPageOn` tests pass unchanged. Not done: a design look in a browser. The dev page proxies to the installed daemon, which is out of bounds, and the kit-dev page has no settings port; the drawn elements from the frame down to each section carry the same chain and classes as before.
- 2026-12-06: review fixes. `settings/inventory.test.tsx` now draws the shipped settings text through `drawnShippedCalling` on the fixture's data with one machine, so every inventory row is read and set on the section parts, not on the old `SettingsPage`. The other `SettingsPageOn` suites (`mcp-proxy`, `your-folder`, `plugins`, `programs`, `starting`, `carrying`, `declared`, `settings-page`, `folder-picker`, `phone-app`) still draw the old composition, and `EverySetting` and the `Open` wiring in `parts/settings/settings.tsx` still repeat what the section drawings build; SET-11 moves those suites and deletes both. The design look was done on fake data with no daemon: a throwaway vite harness drew the shipped description and `Settings("Settings")` through the same ports and a scripted fake client, at 1440, 700 and 390 (with the phone flag) in light and dark. The two were pixel-identical in all six, and so were full-page shots at 1440 in both themes: the rail with its glyphs, the eyebrow headings, and the rail above the column under 720px. Still open: the kit page has no settings port, so its nine settings samples draw only the line saying where settings open. The kit page's fixed port belongs to SET-05, after SET-11 gives the port its final shape.

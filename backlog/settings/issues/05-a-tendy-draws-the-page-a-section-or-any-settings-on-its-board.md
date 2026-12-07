ID: SET-05
Status: in-review
Type: feature
Created: 2026-12-05
Project: settings
Blocked by: SET-11
Spec: [Settings](../spec.md)

# A Tendy draws the whole Settings page, one section or any set of settings on its board, with the page's own parts

**Why**: Brian, 5 Dec: Tendies can draw the whole settings page, one section, or any set of settings, with the same components the page uses. A garden's settings open "by asking its Tendy (drawn on the board)". Step 6 of [the flow](../prototype/settings-flow.html): "show me how merging is set in every garden".

**What**:

- A Tendy writes any settings part with `board.describe`, and it draws on the board the way it draws on the page. `GardensSection()` on a board shows Home and the board's own garden.
- A person's press on a drawn row writes at once, as on the page, with one exception: on a board, a row whose setting is marked critical (Safety, First run, Fallbacks, the roles' toolkits, the toolkits Tend loads) first asks the person to confirm, in words that name the setting, the garden and the change ("Change Safety in Home to Lets every call through?"). On the Settings page a press on the same row writes at once. Brian, 6 Dec, after a security review: a Tendy may place a critical row beside misleading words of its own, so one press must not change it unseen.
- A Tendy learns the parts where it needs them: `settings.read`'s answer and `board.describe`'s words name `GardenSettings(garden, shows)`, `SettingRow(garden, id)` and the section parts.
- The phone and your-folder sections, drawn on a board or the page, ask their machine every second only while their own box is on screen.

**How**:

- Garden descriptions get the settings port, not `NO_SETTINGS`: `drawnOf` in `apps/app/src/garden-app.tsx`. The kit page keeps a fixed one (`apps/app/src/kit-page/kit-page.tsx`).
- `SETTINGS_READ_SAYS` in `packages/protocol/src/settings-change.ts` and the `board.describe` words in `toolkits/board/index.ts` gain one sentence each naming the parts and an example, written to `writing-skills`.
- Who may write is decided in the daemon, not in the drawing: a press on a board asks `changeSettings`, which calls `settings.change` through the app client. The daemon's `app` procedure hands it to `byPerson` (`apps/daemon/src/compose.ts`, `apps/daemon/src/settings/change.ts`). The part never calls through `boards.press`, whose path (`changerOf`) refuses a press the settings toolkit did not draw. Machine settings go through `settings.writeHere`/`writeOn` as today.
- The confirm for a critical row on a board: the row knows it is critical from the declaration (carry `critical` onto `ListedSetting` if it is not there; `SettingDecl.critical` in `apps/daemon/src/settings/tend.ts`), and knows it is on a board from the surface it is drawn on, never from a prop the Tendy writes. Use the kit's existing confirmation, not a new one. The daemon keeps no second rule for it.
- On screen: `InView` (`apps/app/src/descriptions/live.tsx`) says only which surface shows, and every garden board and the page draw with `GARDEN_IN_VIEW`, so it cannot tell. Add a `visible` port to the ports (`apps/app/src/descriptions/description.tsx`): `(element, on: (shown: boolean) => void) => () => void`, bound in `garden-app.tsx` to an `IntersectionObserver` and in `apps/app/test-support/descriptions/ports.tsx` to a controlled one. `usePhone` (`apps/app/src/settings/phone-section.tsx`) and `useYourFolder` (`apps/app/src/settings/your-folder.tsx`) arm their timer only while it says shown.

**How it is proved**:

- A garden whose description holds `SettingRow("home", "pr.landNeedsApproval")` draws that row on its board, naming Home; pressing its switch asks `settings.change` for Home through the app client, and no `boards.press`.
- A garden board holding `SettingRow("home", "gate.safety")`: pressing a new value shows a confirm naming Safety, Home and the new value, and asks `settings.change` only after Confirm; Cancel asks nothing. The same row on the shipped Settings page writes on the press, with no confirm. A non-critical row on a board writes on the press.
- A garden description holding `SettingsPage([...])` with the seven sections draws them all on the board.
- `settings.read`'s answer names `GardenSettings` (daemon test of the tool's words).
- A drawn `PhoneSection()` whose controlled `visible` says hidden asks `phone.state` no more after its first read; when it says shown, it asks every second.
- Each test under 2 s. The design look of a board holding a section, wide and narrow.

**Ref**: `toolkits/board/index.ts` (`board.describe`), `apps/app/src/descriptions/covered.tsx`.

## Comments

- 2026-12-06: built. A garden's board draws with the settings port, not `NO_SETTINGS`: `describedOf` in `garden-app.tsx` hands each of its surfaces an open port whose `opensOn` is the board's garden and whose new `drawnOn` is `"board"`; the Settings page and the out screen say `"page"`, and the kit page keeps `NO_SETTINGS`, so its samples still say where settings open. So every section part, `SettingsPage`, `GardenSettings` and `SettingRow` draw on a board as on the page, `GardensSection()` showing Home and the board's own garden; a `SettingsPage` on a board opens at its top and scrolls the board to no section. A press still asks `changeSettings`, which calls `settings.change` through the app client, never `gardens.press`. `ListedSetting` carries `critical`, the declared why or null, filled by `listedOne` and `listedHere`. On a board, `ByKind` holds a press on a critical row and asks first with the app's `Confirm` (`kit/confirm.tsx`), titled "Change Safety in Home to Lets every call through?" with the why beneath; Change writes, Cancel writes nothing; on the page the press writes at once. The daemon keeps no second rule. `settings.read`'s words and `board.describe`'s words each gain one sentence naming `SettingRow(garden, id)`, `GardenSettings(garden, shows)` and the sections, with an example the kit draws; the nine settings parts' own descriptions say they draw on the page or a board. Visible: rather than a new `visible` field on `Ports` bound to an `IntersectionObserver` inside `garden-app.tsx`, the window's existing `Visibility` port gains `box(element, changed)`, bound to an `IntersectionObserver` in `browser-window.ts` (the composition root's own browser module, as `watch` is) and controlled in `test-support/visibility.ts` (`hideBoxes`/`showBoxes`); every surface reaches it through `ports.window`, and no `GardenApp` caller changed. `useAskedWhileSeen` (`kit/asked-while-seen.ts`) reads once on mount and arms the one-second beat only while the box is on screen; `usePhone` and `useYourFolder` use it. Tests: `settingrow/on-a-board.test.tsx` (confirm, cancel, a plain row on a board, the same Safety row on the page, the seven sections on a board, no scroll on a board), `phonesection/phonesection.test.tsx` (hidden asks once, shown asks every second, hiding stops), a `garden-app` test of `SettingRow("home", "pr.landNeedsApproval")` on Moss's board, a daemon test of `critical` on listed settings, `settings.read`'s words (`change.test.ts`) and `board.describe`'s (`toolkits/board`). Design look on fake data with a throwaway vite harness: a board holding a Card of rows and `GardensSection()` at 1440 light and 720 dark, the board at 360 px, and the confirm over it in dark. Open: the confirm's words name a list setting's change without its new value ("Change Fallbacks in Home?"); the app's `Confirm` dims the whole window, not only the garden's panel as the drawn `Confirm` part's `Cover` does.

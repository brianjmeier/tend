ID: SET-05
Status: ready-for-agent
Type: feature
Created: 2026-12-05
Project: settings
Blocked by: SET-11
Spec: [Settings](../spec.md)

# A Tendy draws the whole Settings page, one section or any set of settings on its board, with the page's own parts

**Why**: Brian, 5 Dec: Tendies can draw the whole settings page, one section, or any set of settings, with the same components the page uses. A garden's settings open "by asking its Tendy (drawn on the board)". Step 6 of [the flow](../prototype/settings-flow.html): "show me how merging is set in every garden".

**What**:

- A Tendy writes any settings part with `board.describe`, and it draws on the board the way it draws on the page. `GardensSection()` on a board shows Home and the board's own garden.
- A person's press on a drawn row writes at once, as on the page.
- A Tendy learns the parts where it needs them: `settings.read`'s answer and `board.describe`'s words name `GardenSettings(garden, shows)`, `SettingRow(garden, id)` and the section parts.
- The phone and your-folder sections, drawn on a board or the page, ask their machine every second only while their own box is on screen.

**How**:

- Garden descriptions get the settings port, not `NO_SETTINGS`: `drawnOf` in `apps/app/src/garden-app.tsx`. The kit page keeps a fixed one (`apps/app/src/kit-page/kit-page.tsx`).
- `SETTINGS_READ_SAYS` in `packages/protocol/src/settings-change.ts` and the `board.describe` words in `toolkits/board/index.ts` gain one sentence each naming the parts and an example, written to `writing-skills`.
- Who may write is decided in the daemon, not in the drawing: a press on a board asks `changeSettings`, which calls `settings.change` through the app client. The daemon's `app` procedure hands it to `byPerson` (`apps/daemon/src/compose.ts`, `apps/daemon/src/settings/change.ts`). The part never calls through `boards.press`, whose path (`changerOf`) refuses a press the settings toolkit did not draw. Machine settings go through `settings.writeHere`/`writeOn` as today.
- On screen: `InView` (`apps/app/src/descriptions/live.tsx`) says only which surface shows, and every garden board and the page draw with `GARDEN_IN_VIEW`, so it cannot tell. Add a `visible` port to the ports (`apps/app/src/descriptions/description.tsx`): `(element, on: (shown: boolean) => void) => () => void`, bound in `garden-app.tsx` to an `IntersectionObserver` and in `apps/app/test-support/descriptions/ports.tsx` to a controlled one. `usePhone` (`apps/app/src/settings/phone-section.tsx`) and `useYourFolder` (`apps/app/src/settings/your-folder.tsx`) arm their timer only while it says shown.

**How it is proved**:

- A garden whose description holds `SettingRow("home", "pr.landNeedsApproval")` draws that row on its board, naming Home; pressing its switch asks `settings.change` for Home through the app client, and no `boards.press`.
- A garden description holding `SettingsPage([...])` with the seven sections draws them all on the board.
- `settings.read`'s answer names `GardenSettings` (daemon test of the tool's words).
- A drawn `PhoneSection()` whose controlled `visible` says hidden asks `phone.state` no more after its first read; when it says shown, it asks every second.
- Each test under 2 s. The design look of a board holding a section, wide and narrow.

**Ref**: `toolkits/board/index.ts` (`board.describe`), `apps/app/src/descriptions/covered.tsx`.

## Comments

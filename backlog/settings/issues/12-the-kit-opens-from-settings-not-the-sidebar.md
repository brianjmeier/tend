ID: SET-12
Status: in-review
Type: task
Created: 2026-12-06
Project: settings
Spec: [Settings, set by agents](../spec.md)
Blocked by: SET-04

# The kit opens from Settings, not the sidebar

**Why**: Brian, 6 Dec: "let's move "The Kit" to settings and away from the sidebar".

**What**:

- The sidebar's foot no longer holds "The kit". It keeps Settings (and Machines and the theme press where they show today).
- Settings' "Look and keys" section ends with a row "The kit", with the words "Every part Tend draws with", and an open press carrying the `list` glyph, which opens the kit page as today.
- The K key still opens the kit (`apps/app/src/shell/keys.ts`).
- On the phone, Settings shows only the phone's own section, so it has no Look and keys and no kit row. The phone reaches the kit through Jump, which still offers "The kit".

**How**:

- Drop `Open("The kit", "list", "kit")` from `sideFoot` in `apps/app/src/shipped/frame.ts`, and from the samples that show Tend's own sidebar: `packages/kit/src/parts/sidebar/sidebar.ts`, `packages/kit/src/parts/shell/shell.ts`. Samples that only show how `Open` or other parts look (`open.ts`, `combobox.ts`, `section.ts`, `card.ts`) stay.
- Add the row to the Look and keys section part from SET-04, as an `Open("The kit", "list", "kit")` in that section's description, so a Tendy drawing the section draws it too.
- Update the tests that assert the sidebar foot's presses.

**How it is proved**:

- The shipped frame's sidebar draws no "The kit" press.
- The shipped Settings page draws "The kit" under Look and keys; pressing it opens the kit tab.
- K still opens the kit.
- Each test under 2 s.

**Ref**: `apps/app/src/shipped/frame.ts:9`, `apps/app/src/shell/tabs.ts:56`, `apps/app/src/kit-page/kit-page.tsx`.

## Comments

- 2026-12-07: built. The sidebar's foot holds Machines, Settings and the theme press, and no kit press: `Open("The kit", "list", "kit")` left `sideFoot` in `apps/app/src/shipped/frame.ts` and the `Sidebar` and `Shell` samples. The Look and keys section (`apps/app/src/descriptions/parts/looksection/looksection.tsx`) ends with a card holding one row, "Every part Tend draws with", and the press "The kit" with the `list` glyph and its K hint. The press is the `Open` part's own drawing: `DrawnOpen` now draws `OpenPress` (`parts/open/open.tsx`), which the section draws with `word "The kit", glyph "list", page "kit"`, so the section, on the page or a Tendy's board, opens the kit through the same `open` act and marks itself current the same way. It replaces the quiet "Every part of the kit" press and its `onKit` prop. The press is drawn inside the section's React drawing, not written into a description, since `LookSection()` takes no children and a Tendy writing it should get the row with nothing to add. The row names the kit once, on the press, rather than heading the row "The kit" and pressing "The kit" beside it. `LookSection`'s kit words say it holds a press that opens the kit. K still opens the kit, proved as before in `garden-app.test.tsx`. Tests: `shipped/frame.test.ts` (no kit press in the foot, on the Mac or through the relay), `frame/hints.test.tsx` (the frame's key hints now read Settings, Jump and Out), `garden-app.test.tsx` (the foot holds Settings and the theme, no kit), `phone/phone-garden.test.tsx`, `shipped/settings.test.tsx` (Look and keys ends with "The kitK", glyphed, beside "Every part Tend draws with", and opens the kit tab), `kit-page/kit-page.shell.test.tsx`, `settingspage/inventory.test.tsx`, `settingspage/settings-page.test.tsx` (pressing it asks for `open kit`). All under 100 ms. Ran `bun test apps/app packages/kit` (3634 pass), `check-types`, `check-deps`. Not done: a design look in a browser.
- 2026-12-07: the phone's door to the kit. Over the relay Settings draws only the phone's own section (`OwnSettings` in `settingspage.tsx`), never Look and keys, so the phone lost its only kit press when the sidebar's foot dropped it. The phone keeps the kit through Jump, whose offered commands still hold `kit`; `phone/phone-garden.test.tsx` now types "kit" into the phone's Jump and finds one "The kit" option, and fails when `kit` leaves the palette's offered list.

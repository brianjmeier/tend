ID: SET-12
Status: ready-for-agent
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

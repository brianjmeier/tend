ID: SET-14
Status: ready-for-agent
Type: bug
Created: 2026-12-06
Project: settings
Spec: [Settings, set by agents](../spec.md)
Blocked by: SET-05

# On a board, every press that reaches past its garden asks first, at one seam

**Why**: Brian, 6 Dec, ruled a cheap guard: on a board a Tendy drew, a press on a critical setting asks to confirm before it writes, because a Tendy may place it beside misleading words of its own. SET-05 built it inside `ByKind` only (`apps/app/src/descriptions/parts/settingrow/by-kind.tsx`). A security review on 6 Dec found the sibling paths it misses: on a board, the Machines rows (`plainIn`, `McpProxyRows`, `LinkedMachineRows`), the Phone section's on and relay writes, and the Sign-ins, Secrets and Updates presses all write as the person with no confirm, and `garden-app.tsx` hands a board the full settings port (`boardSettings`, `drawnOn: "board"`).

**What**:

- On a board, a press asks the person to confirm, in words that name what it changes and where, before it writes, when it is any of: a critical setting's row; any press in Sign-ins, Secrets, Machines, Phone or Updates (they reach this machine or every garden, not the board's own).
- A non-critical row of a garden writes on the press, on a board as on the page.
- On the Settings page nothing asks: every press writes as today.
- One rule in one place. The guard sits where the board's settings port hands out its writes, so every section's writes pass it; `ByKind`'s own check is removed, not kept beside it.

**How**:

- Wrap the writes the settings port gives out when `drawnOn` is `"board"` (`apps/app/src/descriptions/settings-port.tsx`, `boardSettings` in `apps/app/src/garden-app.tsx`): each section's calls and the rows' writer go through one asked-first gate that takes the words of the change. Sections hand it their words; they do not each decide whether to ask.
- Delete the `drawnOn === "page"` branch and `useAskedFirst` use from `by-kind.tsx` once the port gate covers it.
- Where a section press already confirms (removing a linked machine), it confirms once, not twice.

**How it is proved**:

- On a board: pressing a Machines row, the Phone switch, a Secrets Replace and an Updates press each shows a confirm naming the change, and calls nothing until Confirm; Cancel calls nothing.
- On a board: a critical row confirms (the SET-05 proofs still pass); a non-critical garden row writes on the press.
- On the Settings page: none of these presses confirm.
- `by-kind.tsx` holds no board check (the gate is the only one).
- Each test under 2 s.

**Ref**: `apps/app/src/descriptions/parts/settingrow/by-kind.tsx`, `apps/app/src/garden-app.tsx`, `apps/app/src/descriptions/settings-port.tsx`, `apps/app/src/descriptions/parts/settingrow/on-a-board.test.tsx`.

## Comments

- 2026-12-06: SET-05's review fixes built the seam for critical settings: `AsksFirst` in `apps/app/src/settings/readers.ts`, held by `SettingsHere` from the port's `critical` and drawn with the surface's `Cover` (`apps/app/src/descriptions/asked-first.tsx`). Every `DeclaredState` write and save passes it (`useHeld`), and the Phone section's on and relay writes do through its `asked` prop. `ByKind`'s own check and the port's `drawnOn` are gone. What is left here: the presses that are not a critical setting's (Sign-ins, Secrets, the rest of Machines and Phone, Updates) and the linked machine's removal confirming once, not twice.

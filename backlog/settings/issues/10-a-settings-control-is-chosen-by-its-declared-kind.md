ID: SET-10
Status: ready-for-agent
Type: task
Created: 2026-12-06
Project: settings
Blocked by: SET-03
Spec: [Settings](../spec.md)

# A setting's control is chosen by its declared kind, never by its id, and the bag of 24 props is gone

**Why**: Brian, 5 Dec: every part of the page becomes a kit component a Tendy draws too. After [SET-03](03-a-setting-row-and-a-gardens-settings-are-kit-parts.md), `SettingRow` still draws today's `SettingAt`, which tells Programs, Safety, the carried code and the start boards apart by setting id and takes a bag of 24 props (`Place` in `apps/app/src/settings/declared.tsx`). A row a Tendy draws should need nothing but its garden and id.

**What**: `SettingRow` chooses its control by the declared kind: select, toggle, text, folder, repository, count, duration, ssh host, machine, role, toolkit, component, moment, list of records, the programs list, the code carried, the start boards, and Safety's gate with its reviewer line. A refusal says why once, under the control, and the control keeps what was typed. On touch, every control and a list's name press are at least 44 px high. Machine-only rows (your folder, MCP servers, linked machines) are drawn by the Machines section, not by `SettingRow`.

**How**:

- New members of the `Control` union in `packages/protocol/src/settings.ts`, each carrying what it is checked against: `programs` (its `ListControl`), `carried` (its `ListControl`), `starts` (its `ListControl`) and `gate` (its select options). `apps/daemon/src/settings/tend.ts` declares `programs`, `roles.carry`, `roles.board` and `gate.safety` with them. The daemon checks and words each as the list or select it carries: `controlWords`, `fieldTakes` and `takesOf` in `apps/daemon/src/settings/change.ts`, and the checks in `apps/daemon/src/settings/index.ts`. The SDK's `SettingDecl` (`packages/tend/src/declare.ts`) takes the protocol's `Control`, so it gains them too; a toolkit declaring one is refused there, as they are Tend's own.
- Move `pickedField`/`SelectField` (`apps/app/src/settings/kind-fields.tsx`), `controlOf` (`item-entry.tsx`), `ListRows` (`list-items.tsx`), `ProgramRows`, `CarryRows`, `StartRows` and `SafetyRow` into `SettingRow`'s inside, switched on `control.kind`. `YourFolderRows`, `McpProxyRows` and `LinkedMachineRows` move into the Machines section, which owns `yourFolder`, `mcpProxy.servers` and `machines.linked`.
- Fallbacks stay the canvas (`FallbackMaps` in `apps/app/src/settings/fallbacks.tsx`), drawn by its `SettingRow`, measured from the region it sits in rather than `useScroll`.
- Subtract: `SettingAt`, `Place` and the 24 props drilled through it in `declared.tsx`, and `writtenAt`'s raw `call` in `apps/app/src/descriptions/parts/settings/settings-page.tsx`.

**How it is proved**:

- A protocol test decodes each new control kind; a daemon test words a `gate` and a `programs` change as their select and list did.
- `SettingRow("home", "programs")` draws the programs list and `SettingRow("home", "gate.safety")` the gate with its reviewer line, with no branch on a setting id anywhere in the part (`grep` for the ids under its folder finds none).
- A refused write shows the reason once and the field keeps the typed value (FRAME-34).
- On touch, a list's name press is at least 44 px high (FRAME-42).
- The Fallbacks canvas inside a `SettingRow` on a board sizes to its region.
- The tests of `settings-page.test.tsx` "writing, per control" and "list" still pass. Each test under 2 s.

**Ref**: [FRAME-34](../../kit-frame/issues/34-a-refused-setting-says-why-once-and-keeps-what-was-typed.md) and [FRAME-42](../../kit-frame/issues/42-a-name-in-a-list-setting-is-a-press-of-full-height-on-a-phone.md) fold in here. [OWN-19](../../own-toolkits/issues/19-settings-are-picked-not-typed.md)'s kinds are the controls.

## Comments

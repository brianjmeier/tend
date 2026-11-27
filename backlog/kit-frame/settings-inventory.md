# Settings inventory

Written 27 Nov 2026, verified against the code at commit f0a729280a.

Paths are under `apps/app/src/` unless they start with `packages/`, `apps/daemon/`, `toolkits/` or `roles/`. "Kit part" means a part in `packages/kit/src/parts/` (the `PARTS` list in `packages/kit/src/kit.ts:63`). `apps/app/src/kit/*` is the old app kit, not these parts.

## Tabs

1. **Appearance**: Light / Dark / System, and the press that opens The kit.
2. **Keyboard**: Home's Tendy over your other windows (on/off), the keys that open it, and the shortcut list, which you can only read.
3. **Programs and accounts**: Home's Programs, Home's Models (ladders, later `FallbackMaps`), Stop a rested Tendy's program, and the accounts of each machine.
4. **Machines**: This machine and each linked machine. Each holds its daemon row (linked machines only), Linked machines, MCP servers and Your folder, with the Health press.
5. **Phone**: the phone of each machine (status, on/off, relay, pairing, devices, new key), and on a paired phone its own "this phone" page.
6. **Updates**: the build, update status and progress, Refresh to install / Switch now / Retry, the kept release. Shown only when the app has an update port.
7. **Home and gardens**: a garden picker (Home first, then each garden as `gardensOf` lists it, `settings/gardens.ts:6`). It shows every inherited setting for the garden picked: Safety, Automations, Repository, the programs and models a garden overrides, toolkits carried, boards, and every toolkit section (Databases, GitHub, Pull requests, Safety rules, Tickets, Tunnels, your own). Secrets appear only with Home picked.
   - Today these are nav entries: "Home" plus one per garden (`settings/settings-page.tsx:227`). The page opens on one through `first: FirstSection = "home" | TendyId` (`settings-page.tsx:38`). That value is set by the `settings` act (`garden-app.tsx:305-308`), which comes from three places: the Board's "Open settings" (`board/board.tsx:137`), the route picker's Settings press (`kit/route-picker.tsx:426` → `garden-app.tsx:500`), and the Start dialog's settings press (`garden-app.tsx:597-600`).
   - The tab keeps that seat: `first` picks the tab and the garden in the picker.
   - Home is read with `settings.list {}`, a garden with `tendies.settings {tendy}`. Both write with `settings.write {tendy,id,path:[],value}` and give secrets with `settings.secret {id,value}`.

Today's nav order is Appearance, Keyboard, Updates, This machine, each linked machine, Home, each garden (`settings-page.tsx:227`). Accounts and the phone are not tabs today: they sit inside This machine (`settings-page.tsx:301-302`) and inside each linked machine (`settings-page.tsx:146-147`).

## Settings-wide

| Setting or action | Where it is today | Kit part that will hold it | Notes |
|---|---|---|---|
| Where the value comes from: "default" / "chosen here" / "chosen on this machine" / "from {garden}" | `settings/declared.tsx:117-122` `fromWords`, the mark on each `SettingRow` (`:171`) and each list item (`list-items.tsx:84`) | missing: source mark on a row | From is `default`, `machine` or `chosen{at}` (`packages/protocol/src/settings.ts:268`) |
| Use the default / Use what is above | `declared.tsx:172-176`, words from `packages/view/src/repository.ts:7`. Writes `settings.write`/`writeHere`/`writeOn` with `value: null` | Press inside the source-mark row | Only on scalar rows chosen here. List rows instead have Remove on their own items. Secrets have Clear |
| Reading | `declared.tsx:230` "Reading {name}'s settings." | Busy | |
| Refused | `declared.tsx:231-236` red line | Banner (refusal) | |
| Empty | `declared.tsx:237` "Nothing declares a setting for {name}." | Empty | |
| Groups by heading ("Tend", then each toolkit's or role's name) | `declared.tsx:240-246`, `settings/edits.ts:47` | Section | The heading comes from the owner (`apps/daemon/src/settings/index.ts:74-91`) |
| Per-row note: refusal (red) or waiting (clock, info) | `settings/note.tsx`, `use-declared.ts:43-61` | Banner, or a line under the field | Waiting is when the write is queued for a machine that is not answering (`toldOf` + `procedureWords("settings.write")`) |
| Optimistic edit until the reread agrees | `settings/edits.ts:13-27` | (behaviour) | |
| Field by declared kind: select ≤4 → segmented, >4 → menu; toggle; text; json; folder/repository; count; duration; sshHost; machine; role; moment; toolkit/component (plain text) | `settings/kind-fields.tsx:84-114`, `declared.tsx:109-115` | Choice, Picker, Switch, TextField, missing multi-line, FolderField, NumberField, 2×NumberField, Picker, Picker, Picker, missing time, TextField | Without a folder place, folder/repository fall back to text |
| JSON that does not parse | `settings/item-entry.tsx:22-28` "This is not JSON, so nothing was sent: …" | missing multi-line + Banner | |
| Secret row: "given on X / not given on X"; Enter / Replace / Clear; entry with Save / Cancel | `declared.tsx:124-162`, `kit/secret-entry`; writes `settings.secret` | SecretField | Home only (secrets are `homeAlone`, `apps/daemon/src/settings/index.ts:163`). Away: "Entered on {machine} itself…" (`declared.tsx:36,140`) |
| Generic list setting: Add, edit by pressing an item, Remove, entry with Save / Cancel / Esc / Enter, field notes | `settings/list-items.tsx:38-97`, `item-entry.tsx:232-303` | missing: records list | Used by Safety rules' decisions and any toolkit list |
| Header "Settings" + the shown section's name | `settings-page.tsx:159-173` | Head / Title | |
| Phone-only Settings (the phone app reaches only its own page) | `settings-page.tsx:154-157,175-182` | see Phone | |

## Appearance

| Setting or action | Where it is today | Kit part that will hold it | Notes |
|---|---|---|---|
| Appearance: Light / Dark / System | `settings/appearance-section.tsx:13-34`, `appearance.ts:34-41`; `settings.writeHere {id: appearance}` | Choice | Kept per machine (`thisMachine`, `apps/daemon/src/compose.ts:407`). Painted first, rolled back if refused (`appearance.ts:68-73`) |
| Refusal when saving fails | `appearance-section.tsx:27-31` | Banner | |
| Every part of the kit | `settings-page.tsx:283-287` → `onKit` → opens the kit tab | Press, or Open("kit") | |
| Tendy size, sidebar rail | not in the code (prototype only, `tendy-kit/world.js:467-469`) | not built | Ruled out |

## Keyboard

| Setting or action | Where it is today | Kit part that will hold it | Notes |
|---|---|---|---|
| Home's Tendy over your other windows (on/off) | `overlay/overlay-settings.tsx:38`; `overlay/switch.ts:94-108` tells the shell (`overlay_set`), then `settings.writeHere {overlay.on}`. If either refuses, it rolls back | Switch | Only when the Mac shell gives an overlay (`settings/keyboard-section.tsx:9`). Declared as a select Off/On (`apps/daemon/src/settings/tend.ts:35`) |
| The keys that open Home's Tendy: Change the keys → "Press the new keys" / Keep these / Esc | `overlay-settings.tsx:10-23,41-64`; `settings.writeHere {overlay.keys}` | KeyField (it already listens for the next keys) | The Mac's own combinations are refused (`packages/protocol/src/overlay.ts:65-69`), checked before the shell is told (`switch.ts:125`) |
| Help line "If nothing happens…" | `overlay-settings.tsx:65` | Text | |
| Overlay refusal | `overlay-settings.tsx:66-70` | Banner | |
| Shortcut list: Shell 15, Garden 12, Composer 11 | `settings/keyboard-section.tsx:10-32`, `shell/keys.ts:75-127` | ReadField rows (or KeyField read-only) | Read-only today. The prototype has a key field for each (`tendy-kit/world.js:471-479`) |

## Programs and accounts

| Setting or action | Where it is today | Kit part that will hold it | Notes |
|---|---|---|---|
| Programs (Home's): rows with mark, name, on/off switch, Remove (no confirm), details "kind · machine · path", model status ("Reading what it offers…", "Offers N models · checked X ago", "Not asked for its models yet", failure) | `settings/programs.tsx:40-67,139-153`; setting `programs`, `settings.write {tendy: home}` | missing records list, Switch, missing program mark | Inherited: gardens can add their own, shown "from Home" (`programs.tsx:56`). Model status reads `tendies.picks` (`settings-page.tsx:235`) |
| Add a program: offers per machine with Add / "Added" / "Added, turned off", notes, Add one by its path, Cancel, Esc | `programs.tsx:69-137`; reads `programsOn` (`use-set-up`) | Menu or records list + Press | |
| Add one by its path: Machine, Kind, Name, Path with "Use {path}", Turned on, Save / Cancel | `item-entry.tsx:87-110`, fields `packages/programs/src/entries.ts:25-36` | Picker, Picker + mark, TextField, TextField + Press, Switch | Path fills itself when one is found (`item-entry.tsx:93-98`) |
| Models (ladders) | `settings/ladders.tsx:413-425` `LadderRows`; setting `models.ladders` labelled "Models" (`apps/daemon/src/compose.ts:128`) | today's ladders editor sits here until `FallbackMaps` takes the seat | Per ladder: name, Serves role chips with "Every other role", rungs (Change via the route picker, up/down, remove), Add a rung, Refused fallback (set / change / clear), Warning, Return, Back rules, the missing-account warning, Remove. New ladder: Name, First rung, Serves, rules, Save / Cancel (`ladders.tsx:345-411`) |
| Stop a rested Tendy's program: Never / After 5, 15, 30, 60 minutes idle | declared field; `apps/daemon/src/tendies/release.ts:6-10`, setting `models.release` | Picker | Inherited |
| Accounts per program, per machine: heading with mark and adapter; the machine's own sign-in; account rows (name, home, signed in / out / unknown); key tags; spent line "limit · frees at … · reason" or "Signed out · until you sign in" | `settings/accounts.tsx:126-213`; `accounts.list {machine}` | missing records list, Badge | Today under This machine and each linked machine. Needs a machine picker or one group per machine |
| Reading the accounts / refused | `accounts.tsx:204-209` | Busy, Banner | |
| "{program} takes no accounts: it runs on the machine's own sign-in." | `accounts.tsx:179-180` | Text | |
| Add account / Add key tag: name field, Add, cancel ✕, Enter, Esc, refusal | `accounts.tsx:77-124`; `accounts.add` | TextField, Press | |
| Remove an account or key tag | `accounts.tsx:152`; `accounts.remove` | Press (+ Confirm if wanted) | No confirm today |
| Set daily reset / "Resets daily HH:MM zone": "Budget resets daily at", HH:MM, zone, Save, No daily reset, cancel | `accounts.tsx:43,57-75,147-155`; `accounts.schedule` | missing time of day; Picker or TextField for the zone | Key tags only. The zone is a typed text field today (`:63`) |
| Stop starting Tendies after this much a day | not in the code | not built | Ruled out |

## Machines

| Setting or action | Where it is today | Kit part that will hold it | Notes |
|---|---|---|---|
| Health of every machine | `settings-page.tsx:296-298` → opens the health tab | Press / Open("health") | |
| Linked machines: label + Add a machine (menu of ssh hosts not yet linked, notes "Reading the ssh hosts…", "Every ssh host … is linked", `NO_SSH_HOSTS`) | `settings/linked-machines.tsx:114-181`, `packages/view/src/set-up.ts:57,76-80`; setting `machines.linked` (json), `settings.writeHere` | Menu with notes (missing) | This machine only. On a linked machine it shows "Machines are linked from the machine you sit at…" and no Add (`set-up.ts:80,126`) |
| "No machine is linked yet." / kept-value refusal | `linked-machines.tsx:159-164`, `set-up.ts:76,82` | Empty, Banner | |
| Name form when a name is taken: refusal, "Name for {host}", Link, Cancel, Enter | `linked-machines.tsx:81-110,128-138` | TextField, Press | |
| Machine row: name, host, stage (connected / last heard), connecting line, failure line, own hand-off refusal | `linked-machines.tsx:29-79` | Machines (grow it: host, stage, Remove) | |
| Remove a machine: Confirm "Remove {m}?" with three lines, "Remove {m}" / Cancel | `linked-machines.tsx:170-178`, `set-up.ts:115-119` | Confirm | |
| Daemon row of a linked machine: Stopping, Starting, still held, "Stopped by you at…", start failed, "Out of reach since …: cause", "Signed out of {m}…", Connecting, Running, "Running Tend {build}, connected since …"; own hand-off refusal; press refusal | `settings/daemon-row.tsx:28-49,86-128`; `machines.press {machine, verb}` | Machines + Banner + Press | Not shown for This machine (`settings-page.tsx:122` linked only) |
| Stop → Confirm "Stop {m}'s daemon?" listing the Tendies at work and which continue / wait; Start; Restart; Force stop → Confirm "Kill pid N" | `daemon-row.tsx:53-62,100-147` | Confirm, Press | |
| Waiting on a machine: "waiting" (hover shows why), "Its settings appear when it answers." | `settings-page.tsx:123-139` | Busy | `settings.listOn {machine}` refused |
| MCP servers: Add a server → New MCP server: Name, Address, Pinned tools (filter, a switch per tool, notes), Save / Cancel | `settings/mcp-proxy.tsx:141-223`, fields `packages/protocol/src/mcp-proxy.ts:38-46`, `item-entry.tsx:112-151`; setting `mcpProxy.servers`, `settings.writeHere`/`writeOn` | missing records list; TextField; ListField or Switch rows for pins | `thisMachine` (`compose.ts:407`). Tools are read with `mcpProxy.tools` only once the server is saved |
| Each server: signed-in dot, name, address, "pinned …", signed in / out; Sign in / Sign in again → Open the sign-in page, "Address the sign-in page landed on" (hidden), Finish signing in, Cancel; Sign out; Edit (name fixed: "Its sign-in is kept by this name…"); Remove (no confirm) | `mcp-proxy.tsx:53,74-139,160-185`; `mcpProxy.list`, `.signIn.begin`, `.signIn.complete`, `.signOut` | records list, Press, SecretField-like entry | List refusal shown at `:205-209` |
| Your folder of toolkits/ and roles/: Browse, source mark + Use the default, live status ("Asking about your folder.", "Loaded.", "Loaded, and it holds no toolkit or role yet.", "Loaded, but …", "Refused: …"), "Roles / Toolkits from your folder" lines | `settings/your-folder.tsx:47-76`, `packages/view/src/your-folder.ts:27-48`; setting `code.own`, `code.yours {machine}` polled every 1 s | FolderField, ReadField / Text | |
| Handed folder (linked machine, or a folder named on the machine you sit at): "Your folder" + status, e.g. "Nothing is handed from the machine you sit at." | `your-folder.tsx:78-96`, `your-folder.ts:35` | Section, Text | `chosenElsewhere` refusal (`compose.ts:407`) |
| Folder picker dialog: title, Close, search / typed path, known folders, parent folders, ↑↓, ↵ go in, ⌘↵ take, Esc, reading / refused words | `settings/folder-picker.tsx:62-178` | missing: folder picker (kit FolderField leaves the choosing to the page, `packages/kit/src/parts/folderfield/folderfield.ts:9`) | Also used by Repository, the Databases folder, and the Start dialog |

## Phone

| Setting or action | Where it is today | Kit part that will hold it | Notes |
|---|---|---|---|
| Status line: Asking about the phone; off; no relay; unusable relay; relay refused; taken; failed; dialling (with try N); waiting for a phone; Paired with N phones | `settings/phone-section.tsx:306-320`, `packages/view/src/phone.ts:77-119`; `phone.state {machine}` polled every 1 s | Banner | One phone per machine. Today under This machine and each linked machine |
| The phone is on / off: Turn on / Turn off | `phone-section.tsx:345-352`; `settings.writeOn {phone.on}` | Switch | A press today, not a switch |
| The relay's address + Save (only when changed), Enter | `phone-section.tsx:272-304`; `settings.writeOn {phone.relay}` | TextField | Refused relay shown under it |
| Advice when no relay: two lines, the run line, Copy the line ("Copied the line." / "The clipboard refused."), the HTTPS line, How to run a relay (modal of the relay README, Close, Esc) | `phone-section.tsx:182-270` | Text, missing code line with Copy, Press, Sheet (README is Markdown) | |
| Pair a phone / A new pairing code | `phone-section.tsx:356-365` | Press | Hidden while a code has ended (`:358`) |
| Pairing: QR code (or "The link is too long for a code to scan…"), the code letters, the link, Copy the link, "works for …" | `phone-section.tsx:75-114`, `settings/pairing-code.tsx` | missing QR code; missing code line with Copy | |
| Outcome of the last code + A new pairing code | `phone-section.tsx:368-375` | Text, Press | |
| Paired devices: name, last seen, paired, Revoke → "{name} will no longer reach this daemon…", Revoke {name} / Keep it | `phone-section.tsx:116-148`; `phone.revoke` | missing records list, Confirm | The confirm is inline today |
| New key → "A new key forgets every paired phone…", Make a new key / Keep the key | `phone-section.tsx:150-178`; `phone.rekey` | Confirm | Only when a device is paired (`:363`) |
| Call refusal | `phone-section.tsx:366` | Banner | |
| Send needs to the phone + When: Always / When the Mac is asleep | not in the code (prototype `tendy-kit/world.js:491-492`) | Switch, Choice | Ruled: build it. Needs a new declared setting and the daemon side |
| On the phone: Paired as, Through, Forget this pairing, leaving words | `phone/this-phone.tsx:9-38`, `settings-page.tsx:175-182` | ReadField, Press | Only page a phone reaches (`useReach().settings`) |

## Updates

| Setting or action | Where it is today | Kit part that will hold it | Notes |
|---|---|---|---|
| Build id (staged or current; "…" while reading) | `updates/update-settings.tsx:74` | ReadField | Tab only when `updates !== null` (`settings-page.tsx:226`) |
| Status words + progress line | `update-settings.tsx:75-78`, `updates/updates.ts` | Text, Meter | |
| Refresh to install / Switch now / Retry (busy while it runs) | `update-settings.tsx:26-41,79`, `updates.ts:137-145`; native `native_update_install` etc. | Press | |
| "{release} is kept: bun run rollback:local" | `update-settings.tsx:81-86`, `updates.ts:219` | missing code line, or Text | |
| Failure line | `update-settings.tsx:87-91` | Banner | |

## Home and gardens

Every row is inherited (Home → garden). It carries the source mark and "Use what is above" or "Use the default". Reads and writes as given under Tabs.

| Setting or action | Where it is today | Kit part that will hold it | Notes |
|---|---|---|---|
| Home's last heard: "Home's settings as heard … ago" / "… has not been heard from yet." | `settings-page.tsx:308-312`, `packages/view/src/machines.ts:34-39` | Text (status) | Home only |
| Safety: Reviews each call / Lets every call through | `apps/daemon/src/compose.ts:124` `gate.safety` | Choice | |
| Automations: Off / On | `compose.ts:125` `automations` | Switch ("Starts work by itself") | The Board shows only the banner "Automations are off. Nothing here starts by itself." + Open settings (`board/board.tsx:132-140`) |
| The repository this garden's Tendies work in…: Browse | `packages/tend/src/repository.ts:4-10` `repository`; folder picker through `folders.list {on: garden}` | FolderField + folder picker | Refused when git cannot fetch it (`apps/daemon/src/settings/tend.ts:199-202,216-218`) |
| A garden's own Programs, Models, Stop a rested Tendy's program | as in Programs and accounts, with `tendy: garden` | as there | Items from Home show "from Home" and cannot be edited |
| Toolkits each role carries here: Add a toolkit to a role (menu of roles), then a menu per role; lines with where each comes from, fault, Remove; reading / refused / none | `settings/carrying.tsx:80-119`; `tendies.carried {tendy}`; setting `roles.carry` | Menu with notes (missing), records list (missing) | Only in a chosen place (`declared.tsx:211`) |
| The board each role starts from here: Choose a board for a role; a grouped, checked menu per role; "Passed over: …", "Chosen in X: change it there", "Chosen here"; Remove; reading / refused / none | `settings/starting.tsx:116-157`, `packages/view/src/starting.ts:56,73`; `tendies.starts {tendy}`; setting `roles.board` | Menu with groups and checks (missing) | |
| Databases: The Supabase program (text), the folder (folder), the most at once (count 1…), stop when idle (duration, hours + minutes), the checkout recipe (one JSON) | `toolkits/databases/index.ts:401-406` | TextField, FolderField, NumberField, 2×NumberField, missing multi-line | |
| GitHub token | `toolkits/github/index.ts:10` (secret) | SecretField | Home only |
| Pull requests: follow-ups once approved, land only with an approval at its head, stacked stays a draft (toggles); ADR label (text); comments wait for a reader's verdict (toggle); the resolve-threads comment (text); minutes before asking the bot again: 15 minutes / 30 minutes / An hour | `toolkits/pr/rulings.ts:17-38`, `toolkits/pr/landing.ts:378`, `toolkits/pr/nudge.ts:12-22` | Switch, TextField, Choice | |
| Safety rules: the rules Safety judges every call by (JSON) | `toolkits/safety-rules/index.ts:116` | missing multi-line | |
| What Safety allows or refuses, as the person decided: Says, Grants (Allow / Refuse / Read-only git), On and Pattern (only when it allows or refuses), Role ("Every role"), Until (moment); Add / edit / Remove | `toolkits/safety-rules/index.ts:49-58,117`, `list-items.tsx` | missing records list, missing moment | |
| Tickets › Linear API key | `toolkits/tickets/index.ts:214` (secret) | SecretField | Home only |
| Tunnels: the tunnel script on this Mac (text), the remote machine (ssh host menu), your user on it (text) | `toolkits/tunnels/index.ts:136-139`, `kind-fields.tsx:50-57` | TextField, Picker with notes, TextField | |
| Any other toolkit or role setting, including from your folder | `declared.tsx:205-222` | field part by kind | toolkit/component kinds draw as plain text |

## Kit parts missing

- **Records list** (rows with source mark, Add, edit in place with Save / Cancel, Remove). Needed by: Programs, accounts, MCP servers, paired devices, Safety decisions, toolkits carried, boards per role, the generic list setting. `RecordPart` is a history line (`packages/kit/src/parts/record/record.ts:8`). `ListField` is chips (`listfield.ts:9`).
- **Source mark on a setting row** with Use the default / Use what is above. Needed by every inherited or machine row.
- **QR code**. Needed by phone pairing.
- **Code line with Copy** (and its copied / refused words). Needed by: the relay run line, the pairing link, "bun run rollback:local".
- **Time of day and moment**. Needed by: the daily reset HH:MM, and Safety decisions' Until (a moment with zone).
- **Multi-line text / JSON**. `TextField` is one `<input>` (`descriptions/parts/textfield/textfield.tsx:17`). Needed by: the Databases checkout recipe, Safety rules, any JSON setting.
- **Folder picker dialog**. Kit `FolderField` leaves the choosing to the page. Needed by: Your folder, Repository, the Databases folder.
- **Menu with note lines, groups and checked items**. `Menu` holds only `Press` (`packages/kit/src/parts/menu/menu.ts:11`). Needed by: Add a machine (host notes), Tunnels' ssh host, carrying (role menus, "none" words), boards (grouped, checked).
- **Program mark**. Not a kit part (it is `apps/app/src/kit/program-mark`). Needed by: programs, offers, accounts and kind pickers.
- **Route picker** (grouped, layered program → account → model → effort). `Combobox` only narrows a list of presses (`combobox.ts:10`). Needed only by today's ladders editor until `FallbackMaps` (which takes `picker` as a prop).
- **Markdown body in a Sheet**. Needed by How to run a relay (the relay README). This could reuse the transcript Markdown inside Sheet.
- Dropped from 2B's list:
  - **Key capture in KeyField**: it exists. Change listens for the next keys (`packages/kit/src/parts/keyfield/keyfield.ts:9`, `descriptions/parts/keyfield/keyfield.tsx:37-55`).
  - **Duration**: today it is two NumberFields, hours and minutes (`settings/kind-fields.tsx:40-47`). Kit NumberField has `unit`, so the same composition works.

## Where 2B was wrong or incomplete

**Keyboard and kit parts**

- 2B said "Shortcut list (Shell 15, Garden 1, Composer 11)". The code has Garden 12: 11 shortcuts plus "M Comment on a page" (`shell/keys.ts:102-112,122`).
- 2B said KeyField "must capture a chord" and listed "key capture in KeyField" as missing. KeyField already captures (`packages/kit/src/parts/keyfield/keyfield.ts:9`).
- 2B said ProgramMark is a kit part for Programs. It is the old app kit (`apps/app/src/kit/program-mark`), not in `PARTS` (`packages/kit/src/kit.ts:63`).
- 2B said the folder-picker dialog is "FolderField's dialog (Sheet)". Kit FolderField has no dialog; choosing is the page's own (`folderfield.ts:9`, `descriptions/parts/folderfield/folderfield.tsx:7-18`).
- 2B's missing-parts list omits menus with notes, groups and checks (`menu.ts:11` holds only Press). Today's menus need them (`linked-machines.tsx:145`, `starting.tsx:71`, `kind-fields.tsx:52-55`).

**Programs, models and accounts**

- 2B put Programs under "Programs and accounts (app-wide)". `programs` is an inherited Home → garden setting, not app-wide or per machine (`apps/daemon/src/compose.ts:127`, not in `thisMachine` at `:407`). It shows in Home and each garden (`declared.tsx:207`).
- 2B said Models sits under Programs and accounts. Today ladders are the `models.ladders` "Models" setting under the "Tend" heading of Home and each garden (`compose.ts:128`, `declared.tsx:208`), edited by `settings/ladders.tsx`.
- 2B did not say where accounts live. They are per machine, under This machine and each linked machine (`settings-page.tsx:146,301`), read with `accounts.list {machine}` (`accounts.tsx:23`).
- 2B listed Confirm for account Remove. There is no confirm (`accounts.tsx:152`). The same is true of program Remove (`programs.tsx:58`) and MCP server Remove (`mcp-proxy.tsx:136`).
- 2B said the daily-reset zone uses a Picker. Today the zone is typed text (`accounts.tsx:63`), and only key tags have a reset (`accounts.tsx:147`).

**Machines and phone**

- 2B said the phone sits on one Phone tab. Today there is a phone section per machine, under This machine and each linked machine (`settings-page.tsx:147,302`; `phone.state {machine}` at `phone-section.tsx:40`).
- 2B said Turn on / Turn off is a Switch. It is a Press with "The phone is on/off" (`phone-section.tsx:347-351`).
- 2B said Revoke and New key use a Confirm. Both are inline confirms ("Revoke {name}" / "Keep it", "Make a new key" / "Keep the key") (`phone-section.tsx:135-145,159-176`). New key shows only once a device is paired (`:363`).
- 2B omitted the pairing fallback "The link is too long for a code to scan…" (`phone-section.tsx:99`) and the relay README modal's Markdown (`:182-213`).
- 2B's daemon-row states omit "Connecting", "Running", still held, and start failed (`daemon-row.tsx:34-43`). They also omit the own hand-off refusal (`:123`). The daemon row is not shown for This machine (`settings-page.tsx:122,300`).
- 2B omitted the handed-folder section ("Your folder" on a linked machine) (`your-folder.tsx:78-96`) and the away note for Linked machines on a linked machine (`packages/view/src/set-up.ts:80,126`).

**Home and gardens**

- 2B said Automations "is the Board's 'Starts work by itself' switch". The Board has no switch. It shows "Automations are off. Nothing here starts by itself." with Open settings (`board/board.tsx:132-140`). "Starts work by itself" appears only in a kit sample (`packages/kit/src/parts/switch/switch.ts:13`).
- 2B said the Databases Supabase program uses a Picker. It is a text field (`toolkits/databases/index.ts:402`).
- 2B described "the env and seed lines" as more than one setting. It is one JSON setting (`toolkits/databases/index.ts:406`).
- 2B said the tunnel script uses a FolderField. It is a text field defaulting to "tunnel" (`toolkits/tunnels/index.ts:137`).
- 2B omitted Home's last-heard line (`settings-page.tsx:308-312`, `packages/view/src/machines.ts:34-39`).
- 2B omitted the JSON refusal "This is not JSON, so nothing was sent" (`item-entry.tsx:26`).
- 2B omitted the waiting note when a write is queued (`use-declared.ts:47`, `note.tsx:12-18`).
- 2B omitted that toolkit/component kinds fall back to a plain text field (`declared.tsx:114`, `kind-fields.tsx:113`).
- 2B omitted that secrets show only in Home (`apps/daemon/src/settings/index.ts:163,236`) with "given on X / not given on X" (`packages/view/src/machines.ts:30-31`).

**Updates**

- 2B did not say the Updates tab is conditional. It appears only when the app has an update port (`settings-page.tsx:226`). The overlay rows likewise appear only with the Mac shell's overlay (`keyboard-section.tsx:9`).

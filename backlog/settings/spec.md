# Settings: one page of parts that a Tendy draws too

Status: ruled by Brian on 5 December 2026 ("option C"). Tickets SET-01 to SET-11, built in the order of the index in `backlog/README.md`.

The approved flow is [prototype/settings-flow.html](prototype/settings-flow.html), six steps: the page, asking in a garden, secrets first, checking before saving, back on the page, and any part anywhere. The options it was chosen from are in [prototype/settings-design.html](prototype/settings-design.html).

## What Brian ruled

- Settings is one page. No tabs. Sections run down the side: Sign-ins, Secrets, Gardens, Machines, Phone, Look and keys, Updates.
- The order of the work: first the page is redesigned. Then every part of it becomes a kit component on the OpenUI renderer. Then a Tendy draws the whole page, one section, or any set of settings with the same components the page uses.
- A garden lists only the settings it sets itself, marked "set here". The rest reads "as Home". This replaces each row's "Set here" mark and its "Use the default" press.
- The garden dropdown of about 30 gardens goes. A garden's settings open from a gear in the garden's header, and by asking the garden's Tendy, who draws them on the board.
- Secrets are typed by the person and never seen by an agent. A Tendy asks for the secrets it needs up front. The typed text goes from the part to the daemon, and the Tendy holds only a handle. It passes the handle in `settings.change`. Nothing is written until the person presses Save. The page lists only secrets already kept, each with Replace.
- Every change a Tendy proposes lands on a review drawn from the same rows the page uses, with live controls. The person may change any row before Save, and the Tendy hears what the person changed. A person's own press, on the page or on a board, writes at once. The old review card is one particular case of this.
- The fallback maps canvas stays editable by hand. Tendies can also propose changes to it.
- The phone is its own section. It only controls other machines, and no Tendy runs on it. Updates keep their own section.
- Sign-ins get a person icon and Secrets a key icon.
- Settings that only a toolkit or one person's setup needs, and settings edited as a box of JSON, are never form rows only a hand can use. The JSON box leaves the page.

The standing rules this follows are in [docs/agents/rules.md](../../docs/agents/rules.md): "for settings in particular I dont want to keep the current screens, they suck" (27 Nov), and every setting that exists survives; "Settings should be accessable tools … Tend is agent first always for everything" (30 Nov); "Critical configuration require confirmation just like merging a pr or deleting a garden, but they are still agent first" (2 Dec); one tool for the page and an agent.

## The shape

### One store, three readers

The page, a board and a review all read the same settings the daemon keeps (`apps/daemon/src/settings/index.ts`). Nothing about how a value is chosen, layered or written changes: a garden takes what the gardens above it hold unless it holds a value itself, and writing `null` clears its own value so it takes the one above again (`writeOne`, `index.ts`). The wire shape `ListedSetting` (`packages/protocol/src/settings.ts`) already says which garden a value comes from (`from`) and where it would come from without the garden's own (`above`). `above` is a `From`, not a value, and `default` is the declared default, not the value held above, so a garden's listing alone cannot tell when a pick equals what the garden would take anyway. `ListedSetting` gains `aboveValue: Json`, the value the garden would take without its own, computed by `walked(...).value` beside `aboveOf` in `listedOne` (`apps/daemon/src/settings/index.ts`). With `from`, `above` and `aboveValue` a row says "set here" or "as Home" and knows when a pick clears the garden's own value.

### The parts

Every part takes ids and reads its values live, as a description is literal (`apps/app/src/descriptions/DATA.md`). Props are required and positional, with literal unions and `[]` for none.

| Part | Props | What it draws |
| --- | --- | --- |
| `SettingsPage(children)` | the sections it holds | The page: the sections in a column and a rail down the side. It reads its children with `kept` (`apps/app/src/descriptions/parts/drawing.tsx`), as `Tabs` does, and one table maps each section part to its word and icon. On a phone it draws only the phone's own settings. |
| `SignInsSection()` | none | The accounts each program signs in with, on every machine, with the sign-in panels. Person icon. |
| `SecretsSection()` | none | The secrets already kept, each with where it is kept and Replace. Key icon. |
| `GardensSection()` | none | Home's settings whole, then the garden the page was opened for, listing what it sets itself. On a board, that garden is the board's own. |
| `MachinesSection()` | none | This machine and each linked one: the daemon line, Move Home, linked machines, the folder of your own code, MCP servers. |
| `PhoneSection()` | none | Whether the phone reaches this machine, the relay, paired phones and pairing. |
| `LookSection()` | none | Appearance, Home's Tendy over other windows and its keys, the table of keys. |
| `UpdatesSection()` | none | The version, the release line and its one press. |
| `GardenSettings(garden, shows)` | a garden id or `home`; `"set here" \| "all"` | One garden's settings as rows. `set here` lists the rows the garden holds itself and one press for the rest, which read "as Home" or "as" the garden above. |
| `SettingRow(garden, id)` | a garden id or `home`; a setting id | One setting under its label, with the control its kind declares. A press writes at once. A row whose garden is not the board's own names its garden. |

Any chosen set of settings is `SettingRow`s inside a `Card`; there is no third `shows`.

The ask for secrets and the review of a Tendy's change are not new parts. A secrets ask is an ask in the asks store, drawn by the standard `Asks` part. A Tendy's set is one question on its proposals ask (`apps/daemon/src/proposals/`), beside its proposed names and deletions, drawn by the standard `Proposals` part with `HeldSettings` rows (`apps/app/src/descriptions/parts/settingrow/held.tsx`), `SettingRow`'s inside in held mode.

The shipped page is a description of these parts in `apps/app/src/shipped/settings.ts`:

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

A Tendy writes the same parts with `board.describe`. Step 6 of the prototype, merging in every garden:

```
root = Stack("stack", [merging])
merging = Card([Title("Merging, in every garden"), homeLand, homeNudge, theoLand, theoNudge])
homeLand = SettingRow("home", "pr.landNeedsApproval")
homeNudge = SettingRow("home", "pr.botNudgeAfter")
theoLand = SettingRow("<theo-prs id>", "pr.landNeedsApproval")
theoNudge = SettingRow("<theo-prs id>", "pr.botNudgeAfter")
```

`Asks("own")` and `Proposals("asks")` are already in the tail every garden description gets when it leaves them out (`STANDARD` and `standardAfter`, `apps/app/src/descriptions/covered.tsx`), so a Tendy cannot hide a secrets ask or its proposals ask from the person.

The new parts are garden parts (`GARDEN_PARTS` in `packages/kit/src/kit.ts`). Today's one opaque part `Settings(title)` (`packages/kit/src/parts/settings/settings.ts`), which a garden may not write, is deleted.

### How a part reads and writes

Settings are not in the live `Data` stream (`packages/view/src/index.ts`), so a part asks through `Presses` (`apps/app/src/descriptions/acts.ts`), answered in `apps/app/src/answers.ts`, and asks again when the stream moves, as `useArchive` does (`apps/app/src/descriptions/parts/archived/use-archive.ts`). One reading per garden is shared by every part of a drawn description that shows that garden: the settings port holds one reader keyed by garden, so a page or a board of rows asks once per garden, whether the rows sit in a `GardenSettings` or stand alone.

| Question | Asks | Answered by |
| --- | --- | --- |
| `readSettings` | `{garden}` | `settings.list` for Home, `tendies.settings` for a garden |
| `changeSettings` | `{garden, changes}` | `settings.change` through the app client, as the person (`change` with the `page` changer) |

A Tendy's set is answered by its proposals card's one Send, Change or Drop, with the `answer` Act every ask takes. The person's row edits ride the `edited` reply, and `decided` in `apps/daemon/src/settings/change.ts` writes them. A secrets ask is answered with the same `answer` Act.

The section parts keep the call adapters they already have (`accountCalls` in `apps/app/src/descriptions/parts/settings/accounts.tsx`, `phoneCalls` in `apps/app/src/settings/phone-section.tsx`, `mcpProxyCalls` in `apps/app/src/settings/mcp-proxy.tsx`, `yourFolderOn` in `apps/app/src/settings/your-folder.tsx`, `machineSignInCalls` in `apps/app/src/reach/sign-in.tsx`). They are made per machine inside `descriptions/`: `sectionCallsOf(call)` in `apps/app/src/descriptions/settings-port.tsx` builds them, and the port carries the result. `garden-app.tsx` calls `sectionCallsOf` with its client and imports nothing new from `apps/app/src/settings/` or a part's folder, as the host rule in `tooling/check-boundaries.ts` asks. The raw `call` in the settings port goes.

### Who writes, and when

- A person's press writes at once, wherever the part is drawn: the page, a board, or a row that is not a review's own. It calls `settings.change` through the app client, which the daemon's `app` procedure hands to `change` as the `page` changer (`apps/daemon/src/compose.ts`, `apps/daemon/src/settings/change.ts`). It never goes through `boards.press`.
- One exception, ruled 6 Dec after a security review: on a board, a press on a row whose setting is marked critical first asks the person to confirm in words that name the setting, the garden and the new value. On the Settings page it writes at once. The row knows it is on a board from where it is drawn, never from anything the Tendy writes. Built in SET-05.
- A Tendy's `settings.change` writes nothing. It always waits for the person, critical or not. Today a set with nothing critical in it is written at once (`change` in `change.ts`). That ends.
- A Tendy's set and the `was` it read are kept in the state doc under the proposing Tendy (`settings-proposed/<tendy>`), one per Tendy, and stand as one question on its proposals ask. The card shows on that Tendy's own board (`tend.draw(..., "own")`), and its rows name the garden they change. The person may change any row first; those edits stay in the app and ride the `edited` reply of the card's one Send, never into the state doc. Change on the proposals card writes the whole set with the person's values, all or none, through `decided`, which writes it with `change` as the `proposed` changer, and the `was` check still refuses a set whose values moved since it was read.
- After Change or Drop the daemon writes the Tendy a letter: what was picked, and for each row the person changed, what the Tendy proposed and what the person set.
- A Tendy still reaches only its own garden and those inside it, hosted on its own machine, and still never sets a machine's own settings or a garden's repository (`reachRefusal` and `changeRefusal` in `change.ts`). Drawing a part is not changing it: a Tendy may draw any section, and the person's press on it writes as the person.

### Secrets by handle

1. A Tendy calls `secrets.ask {garden, ids}`. The daemon checks each id is a declared secret and opens an ask in the asks store (`apps/daemon/src/asks/index.ts`) in the Tendy's name: one question per secret, titled by its label, with no options and `ownWords: "masked"`. The standard `Asks` part draws it, each entry hidden as it is typed (`SecretEntry`, `apps/app/src/kit/secret-entry.tsx`). The tool answers at once that it asked.
2. The person types and answers. The words go by the `answer` Act and `asks.answer`, as a masked reply to a program's ask does today. A hidden answer is never kept for a machine that is away (`neverWritten` in `apps/daemon/src/compose.ts`, checked in `apps/daemon/src/machines/route.ts`): the call is refused and the person types again. The text never goes through `@Do`, a description, a press the Tendy hears, or OpenUI's form state.
3. Today a Tendy's ask takes only picks (`pickedOf`). A masked question with no options takes words, and only on an ask `secrets.ask` opened. Before anything is settled, kept or mailed, the daemon swaps each masked reply for a handle: an id from `packages/world`, bound to the garden, the secret id and the Tendy that asked, holding the text in memory only. The settled ask, the stream, `heardPicks` and the letter hold the handle, never the text, as `keptOf` withholds a program's masked reply.
4. The Tendy's letter says "`<label>` was typed; pass handle `<handle>` in settings.change". A secret never reads back as more than kept or missing.
5. The Tendy calls `settings.change` with `{id, secret: handle}` among its changes. The set waits like every Tendy's set. Its row reads "typed by you just now, kept for every garden when you pick Change". It is never a control to type into: its one press leaves it out of the set, and the letter then says "`<label>`: you left it out", with no value.
6. A handle binds to the Tendy's set when `settings.change` accepts it; a second change naming it is refused. It is used up by a Change on the proposals card that keeps it. A Drop, a newer set from the same Tendy, or its hour running out forgets it. A refused `settings.change`, or a Change refused by `was`, leaves it as it was.
7. Change on the proposals card writes the settings first, through `check` and `writeAll`, all or none, then keeps each secret through `keepSecret` (`apps/daemon/src/settings/index.ts`). `keepSecret` writes the secret store before its own commit and is not part of `writeAll`'s, so the two are not one write. If `writeAll` refuses, nothing is kept and the handles stay. If a keep fails after the settings are written, the settings stay written, the set waits on the card with the secret row alone and the reason, and the letter says what was saved and what was not.
8. A kept secret is the same in every garden: `keepSecret(id, value)` takes no garden. A Tendy in any garden may ask for one, as the flow's Theo PRs Gardener does, and the review says it is kept for every garden (lean 9).

A handle is refused, and the Tendy told why, when it is unknown; when it was asked by another Tendy, for another garden or for another id; when it is bound to another set or already used; when its change was dropped; when the daemon restarted since it was typed; and when an hour has passed since it was typed, read from the injected clock. A Tendy asking for a secret whose Home is kept on another machine is refused for now, as a Tendy's settings reach only gardens hosted on its own machine.

What this does not change: toolkit code still reads any secret through `tend.setting` with no owner check (`apps/daemon/src/compose.ts`, `packages/tend/src/tend.ts`). That is [SAFE-11](../safety-databases/issues/11-a-credentials-module-like-the-one-before-gardens.md)'s.

### The JSON box

The `json` control kind stays on the wire, because the fallback maps store their item fields as JSON (`apps/daemon/src/models/ladders.ts`) and the canvas is their editor. No row on a human surface draws a box to type JSON into. A JSON setting's row shows what it holds as code, read only, and changes come from a Tendy's `settings.change`, which the review shows as the value before and after. The refusal of unworded values for a Tendy's critical set (`unwordedWords` in `change.ts`) goes: a value `controlWords` cannot word reads as its JSON code. The settings this touches are `databases.checkout` (`toolkits/databases/index.ts`) and `machines.linked` (`apps/daemon/src/machines/linked.ts`, drawn by its own rows). Real fields for the Databases recipe stay with [SAFE-07](../safety-databases/issues/07-the-databases-recipe-as-fields.md).

## What is deleted

- The tabs: `TabKind`, `TAB_WORDS` and the tab router `EverySetting` in `apps/app/src/descriptions/parts/settings/settings-page.tsx`, and the "Programs and accounts" grouping.
- The garden dropdown `GardenPicker` in the same file, and the garden-as-tab meaning of `FirstSection` in `apps/app/src/descriptions/settings-port.tsx`.
- Each row's source words and back press: `fromWords` and the press in `apps/app/src/settings/declared.tsx`, and `backWords` in `packages/view/src/repository.ts`.
- `SecretRow` with Enter and Clear typed on the page, and the board's `SecretField` part, whose typed words go nowhere today (`apps/app/src/descriptions/parts/drawing.tsx`, `packages/tend/src/describe.ts` with its `"secret"` `Sets` member and words, and its uses in `packages/tend/src/testing/contract.ts` and `packages/kit/src/presses.test.ts`).
- The JSON box: the `json` branch of `Field` in `declared.tsx` and the JSON `LongTextField` in `apps/app/src/settings/item-entry.tsx`.
- The rows only a hand can use: `DeclaredSettings`, `SettingAt` and the bag of 24 props `Place` in `declared.tsx`, replaced by `SettingRow` choosing its control by declared kind.
- The prose proposal card with "Change N" and "Drop" (`proposal` and `pressed` in `change.ts`), its check against the drawn prose, and the `card` changer.
- The opaque `Settings` part and its drawing `apps/app/src/descriptions/parts/settings/settings.tsx`.

## Leans taken

Each is a small question the rulings leave open. Brian may turn any of them round.

1. "As Home" says where the value comes from: "as Home", or "as" the garden above when a garden in between holds it. Gardens nest (`apps/app/src/settings/gardens.ts`).
2. The way back in a garden is the prototype's: choosing the value the garden would take anyway clears the garden's own value, and the row goes back to "as Home". There is no separate press.
3. The Gardens section on the page shows Home and the garden it was opened for, not every garden. Every other garden opens from its own gear or its Tendy. This keeps one reading per garden shown.
4. The rail scrolls within the one page. Settings reopens at the section it was left on, as AFTER-16 did for tabs.
5. A machine's own settings carry no mark: they sit under their machine in Machines. A garden on a machine not heard from says so on its section, once.
6. Replace is the only press on a kept secret, as ruled. Removing a secret is not on the page.
7. The MCP proxy's own tokens and client secrets stay on their server's row in Machines; `secrets.ask` covers declared secrets.
8. Sections that ask every second (the phone, your folder) ask only while their own box is on screen, so a board drawing them does not multiply the asking. `InView` (`apps/app/src/descriptions/live.tsx`) says only which surface shows, so this is a `visible` port: the app binds it to an `IntersectionObserver`, and tests pass a controlled one.
9. A Tendy in any garden may ask for a secret and propose keeping it, though a kept secret holds for every garden; the review row says so. The other way is to let only Home's Tendy propose secrets, which the flow's step 3 does not do.

## Tickets this changes

None of these files is edited here; the keeper closes or narrows each when the SET ticket that takes it lands.

| Ticket | What option C does to it |
| --- | --- |
| [FRAME-07 — Settings rebuilt in the design, every setting kept](../kit-frame/issues/07-settings-rebuilt.md) | Superseded: it asks for tabs. Its rule that every setting survives, checked against [settings-inventory.md](../kit-frame/settings-inventory.md), moves to SET-01. |
| [RENDER-05 — Health, the archive, Start a Tendy and Settings are shipped descriptions](../render-layer/issues/05-shipped-screens.md) | Its Settings half moves to SET-04 and SET-11. It closes on Health and the archive. |
| [ASK-14 — Many choices are answered on one card](../asks-and-messages/issues/14-many-choices-are-answered-on-one-card.md) | Done on main: a Tendy's set is one question on its proposals ask, beside its names and deletions, answered by the one Send. SET-07 draws that question with live `SettingRow` rows in held mode and adds nothing beside it. |
| [FRAME-34 — A refused setting says why once, and keeps what was typed](../kit-frame/issues/34-a-refused-setting-says-why-once-and-keeps-what-was-typed.md) | Folded into SET-10: `SettingRow` does it once for every row. |
| [FRAME-42 — A name in a list setting is a press of full height on a phone](../kit-frame/issues/42-a-name-in-a-list-setting-is-a-press-of-full-height-on-a-phone.md) | Folded into SET-10. |
| [OWN-19 — Settings are picked, not typed](../own-toolkits/issues/19-settings-are-picked-not-typed.md) | Built already; its kinds become `SettingRow`'s controls. Close it. |
| [AFTER-16 — Settings reopens on the tab you left](../after-first-install/issues/16-settings-reopens-on-the-tab-you-left.md) | Done; restated for sections in SET-01. |
| [FG-11 — Settings › Fallbacks draws Accounts maps and Models maps](../fallback-graph/issues/11-settings-draws-accounts-and-models.md) | Kept. The canvas moves under Gardens › Home. |
| [SAFE-07 — The Databases recipe is set in fields, not a box of JSON](../safety-databases/issues/07-the-databases-recipe-as-fields.md) | Kept. SET-09 takes the box off the page; SAFE-07 gives the recipe real fields. |
| [SAFE-11 — A credentials module like the one before Gardens](../safety-databases/issues/11-a-credentials-module-like-the-one-before-gardens.md) | Partly taken: typed secrets by handle are SET-06. Who may read a secret stays with it. |
| [GDN-12 — An agent sets up an MCP server, on the person's yes](../gardens/issues/12-an-agent-sets-up-an-mcp-server-on-the-persons-yes.md) and [GDN-11 — A Gardener sets up a garden with tools](../gardens/issues/11-a-gardener-sets-up-a-garden-with-tools.md) | Build on SET-07's review rather than a second way to wait for a yes. |
| [GDN-16 — A Tendy that heads a garden reads the settings of the garden above](../gardens/issues/16-a-tendy-that-heads-a-garden-reads-the-settings-of-the-garden-above.md) | Waits on Brian. Until ruled, a garden's gear shows what the garden holds, which today governs the Tendies inside it but not its head. |
| [CFG-05 — Provider credentials: one seam, every host](../configuration/issues/05-provider-credentials.md) | Station-era; its Settings › Credentials page is superseded by the Secrets section. |
| [Toolkits, roles and flows, the spec for PLUG-11](../toolkit-plugins/flows-spec.md) | Its Toolkits section joins the page as one more section part beside the seven. Its "SET-07's waiting change" and "a Tendy's change reviewed before Save" are now the settings question on the proposals ask, so every enable waits there. Its "Settings › your folder › Plugins" is the Plugins list under Machines › your folder. |

## Who reviews

SET-06 handles a credential and SET-07 gates a critical setting, so each lands only after an independent reviewer ([docs/agents/landing.md](../../docs/agents/landing.md)). Every slice a person sees gets the design look on the kit page, wide, narrow and phone, dark and light.

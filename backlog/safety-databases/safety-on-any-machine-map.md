# Safety on any machine: a map

Read-only map of why Safety refused a Gardener on dev-brian on 27 Nov (Tend 0.1.9), and what a fix would touch. Checkout: `brian/frame-joined` at `4d90d120a0` (the 0.1.9 release commit). Paths are from the repository root.

## The short version

- The reviewer is always started **on the machine of the Tendy it judges**, by that machine's daemon (`apps/daemon/src/compose.ts:504` passes the daemon's own `machine` into every runtime start).
- Its program comes from the **one** Accounts map that serves the role `safety-reviewer`. Maps are chosen by role, then garden, then "everything", and **never by machine** (`apps/daemon/src/models/routing.ts:92-100`).
- Within that map only cards **reached by arrows from "Starts here"** are walked (`routing.ts:139`, `routing.ts:195-202`). A card with no arrow into it is never a candidate. That is why the second card, `claude-code-dev-brian`, was not picked, and why the refusal stayed word for word the same.

## 1. Where Safety is set up today

| What | Id / where stored | Scope | Evidence |
|---|---|---|---|
| Safety on or off | setting `gate.safety`, values `reviewing` ("Reviews each call") and `yolo` ("Lets every call through"), default `reviewing` | a garden setting (read per garden through `settings.read(garden, GATE_SAFETY)`) | `apps/daemon/src/settings/tend.ts:16-18`, `compose.ts:307` |
| What the reviewer runs on | an Accounts map named `safety-reviewer` applied to the role `safety-reviewer`, inside the garden setting `models.ladders` (`MODELS_LADDERS`) | garden setting, written on Home | `packages/view/src/safety-setup.ts:3-17`, `compose.ts:306` |
| Whether a reviewer is "set" | `gatingOf`: `unheard` when Home's ladders cannot be heard, `set` when any Accounts map serves `safety-reviewer`, else `unset` | per garden; asks `choices.serving(...)`, which checks **no machine** | `settings/tend.ts:191-200`, `compose.ts:307`, `apps/daemon/src/models/index.ts:363` |
| Effective Safety | `yolo` if chosen **or** the reviewer is `unset`; otherwise `reviewing` | per garden | `settings/tend.ts:197` |

First run's Safety step (`apps/app/src/first-page.tsx:199-240`):

- "Set up Safety" writes two settings: `models.ladders` with the `safety-reviewer` map holding the one pick, and `gate.safety = "reviewing"` (`first-page.tsx:366`, `safety-setup.ts:14-17`). Any older map named `safety-reviewer` is replaced (`safety-setup.ts:12`, `:15`).
- "Skip Safety" writes `gate.safety = "yolo"` only (`first-page.tsx:367`).
- The map is one pick, so it names **one program, listed for one machine**.

Afterwards Settings shows Safety as the `gate.safety` row with a `SafetyRow` below it (`apps/app/src/settings/declared.tsx:217`). The row asks what serves the reviewer **on the app's own machine only**: `served` calls `tendies.picks` with `kind: "start"`, `role: REVIEWER_ROLE`, `machine: here` (`apps/app/src/settings/settings-page.tsx:271`). It draws the reviewer picker and "Safety is off for … because no reviewer is chosen…" only when **no map at all** serves the role (`apps/app/src/settings/safety-row.tsx:17`, `:35`, `:42-46`). Picking there rewrites the `safety-reviewer` map on Home (`settings-page.tsx:272-275`).

**Is anything about Safety per machine today?** No setting is. The only per-machine fact is the program entry's `machine` field, checked when a start is resolved (`packages/programs/src/entries.ts:86-92`). The machine also decides which daemon judges the call, and so where the reviewer starts (section 2).

## 2. How the reviewer's program is chosen for a call

The path, from a gated call on dev-brian:

1. The Gardener's call reaches the `gate.judge` procedure on its own daemon (`compose.ts:832`). The safety-rules supervisor hands any call its rules leave open to `safety-rules.review` (`toolkits/safety-rules/index.ts:129`, `:215`).
2. `reviewCall` → `reviewerFor(tend, who.tendy, helper)` (`toolkits/safety-rules/review.ts:204`). The reviewer id is kept in the toolkit store under `reviewer.<tendy>` (`review.ts:7`, `:162`). A new reviewer comes from `tend.startOnce(`${tendy}.${round}`, helper, STANDING_BRIEF, "inside")` (`review.ts:166`).
3. The runtime turns a supervisor's start into `startHelper(caller.toolkit, caller.owner, …)` (`apps/daemon/src/runtime/index.ts:440`). The parent is the supervisor's `owner`, which is the checked Tendy (`runtime/index.ts:347`; pinned by the review.test.ts test "the first check starts the reviewer under the checked Tendy…", line 122). Then `startOnce([...], TEND, under, role, brief, "inside", …)` (`runtime/index.ts:337`).
4. compose binds the runtime `start` to `gating.started(parent) ?? roster.startWith({ …, parent, machine, route: null }, …)` (`compose.ts:504`). Here `machine` is **this daemon's own machine**. The route is always `null`, so the reviewer follows the fallbacks and never takes a pick.
5. `roster.startWith` → `models.resolveSpawn(start.parent, start.role, null)` (`apps/daemon/src/tendies/index.ts:609`).
6. `resolveSpawn` (`models/index.ts:258-284`):
   - The map comes from `servingOf(maps(garden), role, gardensAround(garden), fence)` (`models/index.ts:250-256`). The order is: a map applied to the role, then the nearest map applied to a garden around the parent, then a map applied to everything (`routing.ts:97`). With no `safety-reviewer` map, "Main" (Builder, Fixer, Gardener) does not apply, so **Main-everything** serves.
   - The Models map is the one applied to the role, the nearest garden's, or everything's, else none (`routing.ts:98`, `models/index.ts:255`).
   - Cards are ordered by `orderOf(walkOf(pair, fence, () => true), null)` (`models/index.ts:267`). `orderOf` keeps only `walkedFrom(walk.accounts.start, walk.accounts.lines)` (`routing.ts:198`). That is the start card plus every card reached by following lines (`routing.ts:139`, `packages/protocol/src/fallback-maps.ts:38-46`). The conditions on a line are ignored here (`every`).
   - `first = walked.find((rung) => usable(garden, rung.program).kind !== "elsewhere") ?? walked[0]` (`models/index.ts:272`). Then, if that card is not `here`, the start is refused with "The Accounts map … starts the role … on …, and …" (`models/index.ts:276-277`).
   - `usable` checks the program's entry against **this daemon's machine** (`compose.ts:312-315` → `entries.ts:90`).

**What the map's parts mean in the data:**

- "Starts here" is `accounts.start`, a card id (`routing.ts:105`; label `apps/app/src/settings/fallbacks.tsx:103`, `map-canvas.tsx:31`).
- An arrow is a line `{from, on, to}`, made with "Connect…" (`fallbacks.tsx:483`, `:619`). The `on` conditions matter while a Tendy runs (refusal → next card), not at start.
- A card with no arrow into it is kept in `cards`, but no walk reaches it. Account cards have no "map order" fallback. `inMapOrder` (which appends unreached cards) is used only for **Models** cards (`routing.ts:141-142`, `:172`).
- "Add an account" only adds a card (`fallbacks.tsx:493`, `:630`). It draws no line and does not move the start.

**Why `claude-code-dev-brian` was not picked:** it was never in `walked`. `walked = [claude-code]`. `find` found no card usable on dev-brian, so it fell to `walked[0]` = `claude-code`, which is `elsewhere`. That gave the same refusal as before the card was added.

**What a person can do today, in the UI:**

- **Join the cards.** In Main-everything, "Connect…" from `claude-code` to `claude-code-dev-brian`, with any condition. On dev-brian, `walked = [claude-code, claude-code-dev-brian]`, and `find` takes the second card, the first one usable there (`models/index.ts:272`). On the Mac, `find` still takes `claude-code`, so the Mac's reviewer is unchanged. While a Tendy runs on the Mac, `hereOnly` marks the dev-brian card unusable (`models/index.ts:294-297`), so the new arrow never moves a Mac run onto it. The arrow is a misreading in the drawing, though: it says "fall back to dev-brian", and its real effect is "on dev-brian, start here". Because Main-everything serves everything, the same change also lets every other role not in Main start on dev-brian.
- **Reorder, by making `claude-code-dev-brian` the start.** dev-brian works, and the Mac breaks: the Mac's walk becomes `[claude-code-dev-brian]` → `elsewhere`, so the Mac's reviewer and every role served by Main-everything are refused.
- **A separate map** applied to the role `safety-reviewer` wins on **every** machine (`routing.ts:97`), so one card still covers one machine. It helps only if it holds both cards joined as above. Applied to **gardens** instead, it serves the reviewer of every Tendy standing in those gardens wherever it runs, because the reviewer's parent is the checked Tendy and `gardensAround` walks up from it (`compose.ts:321`). It also serves every other role there not named by a role map. So this split is by garden, not by machine.
- First run's step and the Settings picker cannot do it. Each writes one pick into one map (`safety-setup.ts:14-17`).

## 3. Could the reviewer run on another machine than the Tendy it judges?

Not today. Taking each piece in turn:

| Piece | Where it lives | Crosses the link? | Evidence |
|---|---|---|---|
| Where the reviewer starts | the judging daemon's own machine | no: `machine` is fixed in the bound `start` | `compose.ts:504` |
| `"inside"` | which garden the new Tendy stands in (under the starter vs beside it); it says **nothing about machine** | n/a | `packages/tend/src/tend.ts:56`, `:283-289`; `runtime/index.ts:344-348` |
| The start-once record (`starts …` part) | the judging daemon's writer doc | no | `runtime/index.ts:311-317` |
| `reviewer.<tendy>` and `check.<reviewer>` | toolkit store = `storeOver(writer, ["tools", toolkit])`, the daemon's own doc | no | `runtime/index.ts:196`; `review.ts:162`, `:188`, `:208` |
| The check, as mail | `tend.mail` → `letters.send`; `mail.deliver` is addressed to the recipient Tendy and kept | yes, routed to the recipient's machine | `compose.ts:522`; `packages/protocol/src/procedures.ts:424`; `apps/daemon/src/mail/index.ts:255`, `:263` |
| What the Tendies were told (`tend.told`) | `tendies.told`, addressed to the Tendy | yes (the chain already reaches Home on the Mac) | `compose.ts:523`; `procedures.ts:383`; `review.ts:154` |
| The verdict (`safety-rules.verdict`) | runs on the **reviewer's** daemon and writes `check.<reviewer>` into **that** daemon's store | no | `review.ts:276-300`, `runtime/index.ts:196` |
| The wait for the verdict | polls the **judging** daemon's store | no | `review.ts:186-195` |

So a reviewer on the Mac judging a dev-brian call would get its mail and could read what the Tendies were told. But its verdict would land in the Mac's store, while dev-brian polls its own store and times out after 40 s (`review.ts:194`). To make it work, the reviewer would have to be started on another machine (the start would go through the routed `tendies.start`, `procedures.ts:358`, rather than the bound local `start`), and the held check and verdict would have to be reached across the link. Not checked: whether `tend.end` and `getTendy(tend.roster(), …)` on a far reviewer behave as they do for a local one. The roster does list far Tendies (`tendies/index.test.ts` test "a roster entry names the machine its record was started on…", line 599).

## 4. The same question for ordinary roles

- The Start sheet keeps a chosen machine `on` and reads its picks from that machine (`apps/app/src/spawn/spawn.tsx:83`, `:96`). It sends `tendies.start` with `machine` (`spawn.tsx:103`, `apps/app/src/garden-app.tsx:544`). `tendies.start` is routed to that machine's daemon (`procedures.ts:358` `itsMachine`). "The garden's fallbacks" sends `route: null` (`spawn.tsx:26`, `kit/route-picker.tsx:42`).
- That daemon runs the same `resolveSpawn` (`tendies/index.ts:609`). A Builder on dev-brian takes the map **Main** (applied to Builder) over Main-everything (`routing.ts:97`). Main's only card is `claude-code` → refused: "The Accounts map Main starts the role builder on claude-code, and the program claude-code is listed for the machine local, not for dev-brian, where this Tendy runs." So yes, it is refused the same way. The Gardener started this morning got past it only because its program was picked by hand (`models/index.ts:259-262`).
- The Start sheet does not warn first. For `kind: "start"` the picks name the serving map, and `serving` checks no machine (`compose.ts:821-822`, `models/index.ts:363`).

## 5. What the person sees

Every string on this path, exactly as written:

| Words | Source | Raw ids in it |
|---|---|---|
| `${by} refused ${call}: ${reason}` → "safety-rules refused board.add: …" | `packages/tend/src/tend.ts:495` | toolkit id `safety-rules`, call id `board.add` |
| "No reviewer could be started, so the call is refused: ${picked.why}" | `review.ts:205` | — |
| "The Accounts map ${ladder.name} starts the role ${role} on ${first.program}, and ${use.why}." | `models/index.ts:277` | role id `safety-reviewer`, program name |
| "the program ${name} is listed for the machine ${entry.machine}, not for ${here}, where this Tendy runs" | `entries.ts:90` | machine ids `local`, `dev-brian` |
| "The Accounts map ${ladder.name} has no card yet: add an account to it under Fallbacks." | `models/index.ts:265` | — |
| "Every card of the Accounts map … is refused on this machine for the role ${role}…" | `models/index.ts:274` | role id |
| "Its reviewer ${name} did not answer within 40 s, so the call is refused." (and siblings) | `review.ts:181-194` | — |
| "${name} made a call, and Safety refused it: ${reason}…" / "Safety refused ${short}: let it run?" / "Allow once", "Always allow" | `apps/daemon/src/gate/asked.ts:57`, `:60`, `:9-11` | whatever `reason` holds (all of the above) |
| "Home cannot be heard from this machine, so what a Tendy started here would run on is not known, and nothing was started." | `settings/tend.ts:185` | — |
| "Safety is off for ${name} because no reviewer is chosen, so every call runs unchecked." | `safety-row.tsx:17` | — |
| "The reviewer runs on", "Choose what the reviewer runs on first.", "Nothing is chosen yet.", "Set up Safety", "Skip Safety", "Skipped, every call a Tendy makes runs unchecked. Safety can be turned on later in Settings › Home and gardens." | `first-page.tsx:215-229`, `safety-setup.ts:19-23` | — |

Where friendlier names could come from:

- **Machine.** The page already has `machineWords` ("Home's machine" for the root's machine, else the id) and `machineChoices` (`packages/view/src/machines.ts:5-9`, `:22-23`). The daemon has no such helper. It does know the root's machine (`tendies/index.ts:458` `homeOn`), so "Home's machine" can be written there the same way. Linked machines have no name other than their id today.
- **Role.** The registry's role has an id only (`roles/safety-reviewer/index.ts:4`). "the reviewer" would read better than `safety-reviewer`.
- **Call.** `board.add` comes from the toolkit prefix (`tend.ts:495`). The ask's `short` (`asked.ts:60`) is the same.

## 6. Tests that pin this behaviour

- `apps/daemon/src/models/index.test.ts:94` "a rung on another machine's program is passed over, neither used nor an error; when every rung is, the start is refused naming the first". It pins the `find … ?? walked[0]` rule and the exact refusal words (line 102).
- `apps/daemon/src/models/index.test.ts:427` "a pick of a program the garden does not list, one turned off, and one listed for another machine is refused in the words the program's entry gives".
- `packages/programs/src/entries.test.ts:82` "an entry listed for another machine is elsewhere, naming both machines". It pins the machine-id words.
- `apps/daemon/src/models/routing.test.ts:280` "orders the accounts from the start, each with the model it runs for the model wanted". `:149` "no rung outside the fence is walked". `:165` "a rung whose credential this machine does not have is passed over". `:251` "of two restored accounts free at once, the one nearer the start is taken".
- `toolkits/safety-rules/review.test.ts:122` "the first check starts the reviewer under the checked Tendy, helping the toolkit, with the standing brief, and mails it the check in Tend's hand". `:145`, `:165`, `:173` cover reuse, the 40 s timeout and a reviewer that leaves.
- `apps/daemon/src/safety-setup.test.ts:110`, `:124`, `:139`, `:152` cover the default Safety value across restarts, and "a call the rules leave open starts a reviewer under the Builder, on the program and model picked in the step".
- `apps/daemon/src/tendies/index.test.ts:558` "a start runs on the route models resolves for its role…". `:589` "a daemon on another machine keeps its Tendies there…".
- `apps/daemon/src/compose.test.ts:1211`, `:1224` (what `tendies.picks` lists per machine), and `:3512` ("a Builder on devbox standing in Home's garden starts one beside itself…").
- `apps/app/src/settings/fallbacks.test.tsx` covers the drawing of cards, lines and the start. Any change to what an unjoined card means shows there.

## Ways on (options, not a plan)

**(a) The walk takes the first card on this machine, wherever it sits; Settings says per machine what serves Safety.**
- *What a person sees and does:* they add `claude-code-dev-brian` to the map and it just works. Under Safety, Settings shows one line per linked machine: "On dev-brian the reviewer runs on claude-code-dev-brian", or "On dev-brian no card runs, so Safety is off there".
- *What changes:* `resolveSpawn` builds its order from `inMapOrder` for accounts (reached cards first, then the rest), as Models maps already do (`routing.ts:141`, `models/index.ts:267-272`). `tendies.picks` and `SafetyRow` ask each machine, not only `here` (`settings-page.tsx:271`). `gatingOf.served` becomes per machine. That is small in models, medium in Settings.
- *Cost and risk:* an unjoined card stops meaning "parked", and the drawing still does not show the machine split. It strains "the element itself must be clear" unless each card shows its machine. Tests at `models/index.test.ts:94` and `routing.test.ts:280` change.
- *Rules:* serves "Safety on any machine" and "unconfigured is off and says so" (once `served` is per machine).

**(b) One reviewer anywhere in reach judges every machine's calls.**
- *What a person sees and does:* nothing new to set up. The Mac's `claude-code` reviews dev-brian's calls.
- *What changes:* the reviewer starts on the machine its map's first usable card names, through the routed `tendies.start` instead of the bound local `start` (`compose.ts:504`). The held check and the verdict move from the local toolkit store into something both daemons reach, such as the verdict carried back by mail or a routed read (`review.ts:276-300`, `:186-196`, `runtime/index.ts:196`). That is medium to large: it is a new cross-machine contract for supervisors.
- *Cost and risk:* every gated call on dev-brian then depends on the link. "A machine that cannot hear Home is an outage" already holds for settings (`settings/tend.ts:193`), but now each call also waits on a link round trip. The reviewer works in a folder on the Mac, not beside the code it judges (`roles/safety-reviewer/index.ts:13`).
- *Rules:* serves "no per-machine set-up", and leans on the outage rule.

**(c) Safety's own set-up asks, per machine, what the reviewer runs on, apart from the Fallbacks maps.**
- *What a person sees and does:* in Settings › Safety, "The reviewer runs on", with one picker per machine (first run asks for this machine). A machine left unpicked says "Safety is off on dev-brian: choose what the reviewer runs on there".
- *What changes:* the `safety-reviewer` map holds one pick per machine, or a small `safety.reviewer` setting keyed by machine. `reviewerLadders`, `SafetyRow` and `gatingOf` read it per machine, and `resolveSpawn` for the reviewer filters by machine (`safety-setup.ts:14-17`, `safety-row.tsx`, `settings/tend.ts:191-200`). Small to medium.
- *Cost and risk:* a second way to say "what runs a role" beside Fallbacks, but it is the one Safety's step already uses. Fallback on a spent reviewer account comes only from what that machine's pick carries.
- *Rules:* serves pickers over typed ids, unconfigured-is-off per machine, and words without raw ids (the machine is named in the picker).

**(d) Plus, whichever is picked: the refusal and the drawing stop needing a caption.**
- Each account card shows its program's machine ("on dev-brian", or "on Home's machine").
- An unreached card is drawn as not walked.
- The refusal reads, for example, "Safety could not start a reviewer on dev-brian: no card of Main-everything runs there. Choose what the reviewer runs on there in Settings › Safety", with the role and machine words from `machineWords`.
- Small. It touches `entries.ts:90`, `models/index.ts:277`, `review.ts:205` and the card words in `fallbacks.tsx`. It fixes the "confusing" half on its own, whatever is chosen for the "set up on any machine" half.

**My view:** (c) with (d). The owner's words are "set up safety on any machine". (c) makes that a visible step per machine in the place Safety is already set up, and it keeps the Fallbacks walk's meaning unchanged, so no Mac behaviour moves. It also lets `gatingOf` say "off on dev-brian" honestly instead of refusing every call. (a) is the smallest code change, but it changes what an unjoined card means for every role, without the drawing showing why. (b) adds a cross-machine contract and a link round trip to every gated call.

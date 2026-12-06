ID: SET-07
Status: ready-for-agent
Type: feature
Created: 2026-12-05
Project: settings
Blocked by: SET-05, SET-10
Spec: [Settings](../spec.md)

# A Tendy's change waits on a review of live rows, the person can change any row before Save, and the Tendy hears what changed

**Why**: Brian, 5 Dec: every change a Tendy proposes lands on a review drawn from the same rows, with live controls; the person may change rows before Save; the Tendy hears what the person changed. A person's own press anywhere writes at once. The old review card is a particular case of this. Step 4 of [the flow](../prototype/settings-flow.html). Today the card is prose with "Change N" and "Drop" (`proposal` in `apps/daemon/src/settings/change.ts`), and a set with nothing critical in it is written without asking.

**What**:

- Every `settings.change` from a Tendy writes nothing and waits for the person: "Change N settings in <garden>, proposed by <Tendy>", one row per change drawn with `SettingRow` showing what it is now and the proposed value in its live control, then Drop and Save. It shows in the Needs you card (`Proposals`) beside proposed names and deletions, on the proposing Tendy's own board, where its card shows today and its proposed name does.
- The person may change any row first; such a row is marked "changed by you". Those changes are held, not written.
- Save writes the whole set, with the person's changes, all or none. If anything moved since the Tendy read it, nothing is written and the review is drawn again as it now reads.
- The Tendy's letter says saved or dropped, and for each row the person changed, what it proposed and what the person set.
- A newer change from the same Tendy replaces its waiting one, as today.
- Every garden board shows its waiting changes even when its description leaves them out.

**How**:

- Daemon: a waiting change is kept in the state doc under the proposing Tendy, one per Tendy, as a proposed name is: the garden it changes, the Tendy's set and its `was` values. `change` in `change.ts` keeps it instead of writing or drawing a card, and the Tendy's line in the stream carries it (`TendyLine` in `packages/protocol/src/tendies.ts`, beside `proposedName`). Fallbacks and a role's models and accounts carry their worded lines (`options.runs.worded`) and show them read only until SET-08.
- Save and Drop: person-only daemon procedures `settings.save {tendy, edits}` and `settings.drop {tendy}` (`"app"` in `apps/daemon/src/compose.ts`). Save runs the same `check` and `writeAll` over the set with the edits put in, comparing `was`, not drawn prose, then removes the waiting change. The letter's words come from `valueWords`/`lineOf` in `change.ts`.
- View: `AsksView` (`packages/view/src/index.ts`) gains `changes`, filled in `packages/view/src/fill.ts` from the own Tendies' waiting changes as `names` is. Two `Act`s beside `keepName` and `dropDeletion`: `saveChange {tendy, edits}` and `dropChange {tendy}`, sent by the host's `onAct` in `apps/app/src/garden-app.tsx`.
- Part: `Proposals` (`apps/app/src/descriptions/parts/proposals/proposals.tsx`) draws each change as a card of `SettingRow`'s inside in held mode: a press changes the held edit in the app and never writes; Save sends the edits with the Act. No new part and no new `STANDARD` entry: `standardAfter` (`apps/app/src/descriptions/covered.tsx`) already adds `Proposals("asks")`, and its `holdsAsks` counts a waiting change.
- `SETTINGS_CHANGE_SAYS` in `packages/protocol/src/settings-change.ts` says every set waits for the person's Save, that they may change it first, and that the letter says what they changed.
- Subtract: `proposal`, `pressed`, `redrawnCard`, `waitingIn`, `proseIn`, `CARD_CHANGED`, `PRESSED_ALREADY`, the `card` changer in `changerOf`, and the settings region card; the "unworded" refusal stays only until SET-09.

**How it is proved**:

- Daemon tests: a Tendy's non-critical set writes nothing until Save; Save with one row edited writes the edit and mails "you proposed 2 h, they set 1 h 30"; Drop writes nothing and mails "dropped"; a set whose value moved after it was read is refused at Save and the review is redrawn.
- A Save sent twice writes once; the second is refused as gone.
- A Tendy proposing a change to a garden inside its own: the change shows on the Proposals card of the Tendy's own board, naming the garden it changes.
- A drawn `Proposals("asks")` over data holding a waiting change draws one live row per change; pressing a row's control asks no `settings.change`; Save sends `saveChange` with the edit.
- A garden description with no `Proposals` still draws a waiting change.
- A person's press on the page while a change waits writes at once.
- Each test under 2 s. An independent reviewer before landing: this gates critical settings. The design look of the review, wide, narrow and phone.

**Ref**: [ASK-14](../../asks-and-messages/issues/14-many-choices-are-answered-on-one-card.md): waiting changes join its one card. [GDN-12](../../gardens/issues/12-an-agent-sets-up-an-mcp-server-on-the-persons-yes.md) and [GDN-11](../../gardens/issues/11-a-gardener-sets-up-a-garden-with-tools.md) build on it. [ASK-13](../../asks-and-messages/issues/13-every-option-takes-words-and-an-answer-is-one-card.md) is the model for telling the Tendy what was picked.

## Comments

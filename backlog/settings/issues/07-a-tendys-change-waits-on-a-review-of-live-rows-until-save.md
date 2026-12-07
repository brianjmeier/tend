ID: SET-07
Status: in-review
Type: feature
Created: 2026-12-05
Project: settings
Blocked by: SET-05, SET-10
Spec: [Settings](../spec.md)

# A Tendy's change waits on a review of live rows, the person can change any row before Save, and the Tendy hears what changed

**Why**: Brian, 5 Dec: every change a Tendy proposes lands on a review drawn from the same rows, with live controls; the person may change rows before Save; the Tendy hears what the person changed. A person's own press anywhere writes at once. The old review card is a particular case of this. Step 4 of [the flow](../prototype/settings-flow.html). Today the card is prose with "Change N" and "Drop" (`proposal` in `apps/daemon/src/settings/change.ts`), and a set with nothing critical in it is written without asking.

**What**:

- Every `settings.change` from a Tendy writes nothing and waits for the person, critical or not. It waits as one question on the proposing Tendy's own proposals card (main's ask, [ASK-14](../../asks-and-messages/issues/14-many-choices-are-answered-on-one-card.md)), beside its proposed names and deletions: "Change N settings in <garden>?", then Change N settings and Drop, sent with the card's one Send. Send is Save.
- On a board the question is drawn as the settings' own `SettingRow` rows in held mode: each live control holds the proposed value, says what it is now ("Now Off"), and a row the person changed reads "changed by you". A press changes only what the answer will carry; it never writes. A row pressed back to its proposal is no change.
- Fallbacks and a role's models and accounts stay their worded lines, read only, until SET-08; an edit to one is refused.
- Change writes the set with the person's values, all or none. If a value moved since the Tendy read it, nothing is written and the card shows the set as it now stands (main's was-check).
- The Tendy's letter says what was picked, and under the question, for each row the person changed: "<setting>: you proposed 2 h, they set 1 h 30". Drop writes nothing and says nothing of the change.
- A newer set from the same Tendy replaces its waiting one; a card answered twice writes once; a critical setting the card cannot word is still refused. A setting that is not critical and that the card cannot word waits all the same: its row is live, and its prose line says only the settings page shows the new value. All of main's guards stay.
- Talk and the floating panel draw the same question in prose with Change and Drop: they have no live rows there.

**How**:

- Protocol (`packages/protocol/src/ask.ts`): a `Question` carries `settings: ProposedSettings | null`, the garden and its rows (`setting` with its id, proposed value and the daemon's words for what it is now, or `worded` with its line). A reply may be `edited`: the picked labels plus `edits: SettingEdit[]`. Fixtures gain `"settings": null`.
- Asks (`apps/daemon/src/asks/index.ts`): `answering` gets each question's `Chose` (labels and edits) and returns `Taken`, whose `said` lines go under the question in the answer letter. An edit to an id that is not a setting row, or the same setting twice, is refused in words before anything runs, checked once in `answer`, as the labels are checked against the options. A stated question keeps its settings when the ask is kept and restated.
- Proposals (`apps/daemon/src/proposals/index.ts`): a `Choice` carries `held` (the set and `changed(edits)`), and `decide(yes, edits)` gets the edits only on yes.
- Settings (`apps/daemon/src/settings/change.ts`): `change` holds every Tendy set at `settings-proposed/<tendy>` as main does; its choice carries the rows (`rowsOf`), and `decided` writes the set with the edits put in through the same `change`, as the `proposed` changer, so the field checks and was-checks run as before. The words are the page's: `valueWords` and `settingsCounted` moved to `packages/view/src/setting-words.ts` and the daemon's copies were removed.
- App: `SettingRow` gains held mode (`HeldSettingRow`); `HeldSettings` (`apps/app/src/descriptions/parts/settingrow/held.tsx`) draws a question's rows inside `FromLive`. The answering state holds edits beside picks (`hold`), kept across a restate while the row still stands with the same proposed value, found by the settings question's garden, not its place on the card. A held row's "Now" is the row's own `now`. A press in a held row that would write elsewhere, the reviewer pick under Safety, writes nothing and says a reviewer is chosen on the settings page. `Decision` and `AskCard` draw the rows; `AskCard` takes them as a `rows` slot, so the board passes `HeldSettings` and Talk passes `null`, keeping descriptions' parts out of the asks module.
- Words: `SETTINGS_CHANGE_SAYS`, `SETTINGS_PROPOSED`, and `critical`'s meaning in `settings.read` and `declare.ts` say every set waits, that the person may change rows first, and what the letter says; critical now marks what a press on a board asks first.
- Subtracted against the 5 Dec plan: no `TendyLine` field, no `settings.save`/`settings.drop` procedures, no `saveChange`/`dropChange` Acts, no second card or need. The set rides main's proposal ask.

**How it is proved**:

- Daemon (`compose.test.ts`): a set with nothing critical waits, and a Send with one row changed writes the person's value and mails "you proposed 3 h, they set 1 h 30"; a changed row then Drop writes nothing; stray, doubled and unfit edits are refused and the set still waits; the question's rows name the garden; the head of a garden's set waits on its own card; a model change shows as a worded row and an edit to it is refused. Main's tests of a moved value, a replacing set, a double answer and an unworded critical value still pass.
- Proposals (`proposals/index.test.ts`): a set's rows stand on its question, Change hands on the edits, Drop hands none, the letter says what changed.
- App (`settingrow/held.test.tsx`): the card draws live rows with what each is now and a worded row as words; a press asks no `settings.change`, marks the row, and Change sends `edited`; a row pressed back sends a plain pick.
- Words (`packages/view/src/setting-words.test.ts`): durations read "2 h", "1 h 30", "45 min".
- `bun run check-types`, `bun run check-deps` and `bun run test` pass.

**Ref**: [ASK-14](../../asks-and-messages/issues/14-many-choices-are-answered-on-one-card.md): waiting changes join its one card. [GDN-12](../../gardens/issues/12-an-agent-sets-up-an-mcp-server-on-the-persons-yes.md) and [GDN-11](../../gardens/issues/11-a-gardener-sets-up-a-garden-with-tools.md) build on it. [ASK-13](../../asks-and-messages/issues/13-every-option-takes-words-and-an-answer-is-one-card.md) is the model for telling the Tendy what was picked.

## Comments

- 2026-12-07: Brian ruled, on the rebase onto main where ASK-14 landed (a Tendy's settings set is one question on its single proposal ask, answered by one Send, in `apps/daemon/src/proposals/`): keep both. Main's proposal ask and its one Send stay the way a Tendy proposes; its settings question is drawn with this ticket's live rows, editable before Send, and the Tendy hears what the person changed. Send is Save. This ticket is rebuilt on main's proposals model; no second card, no second need.
- 2026-12-07, Claude (Opus 5.5): rebuilt on main's proposal ask per Brian's 7 Dec ruling: keep both; main's proposal ask and its one Send stay; its settings question draws with the live SettingRow rows in held mode, editable before Send; Send is Save; the Tendy hears what the person changed, row by row; no second card, no second need, no separate waiting machinery; every guard main has stays. The old SET-07 commits (6aafc74828, 4d0098ade7 on `backup/settings-option-c-pre-rebase`) gave the held `SettingRow` and the shared setting words; their own waiting change, procedures and Acts were not carried. Decisions: rows ride the question (`settings`) so the ask stays a view of its records; edits ride a new reply kind `edited` instead of a field on every pick; every Tendy set waits, as the spec says. Open: an independent reviewer before landing (this gates critical settings); the design look of the held rows, wide, narrow and phone; whether Talk and the panel should draw live rows rather than prose.
- 2026-12-07, Claude (Opus 5.5): review fixes. A row pressed back to a proposal that equals the garden above is no change. A held Safety row's reviewer pick no longer writes Home's Fallbacks live. The "Now" words come from the daemon on each row, so a toolkit or board value is named on the card as in Talk. Only an unworded critical setting is refused; an unworded setting that is not critical waits as a live row. Kept edits follow the settings question when a deletion or a name lands before it, and drop for a row a newer set proposes another value for. The edits check runs once, in `asks.answer`: it stays in asks because a reply is checked against its own question there, labels and rows alike. The head-of-Shed test sets the reviewers desk again, now through Home's card.

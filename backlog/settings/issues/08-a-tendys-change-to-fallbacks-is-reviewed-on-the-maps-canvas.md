ID: SET-08
Status: in-review
Type: feature
Created: 2026-12-05
Project: settings
Blocked by: SET-07
Spec: [Settings](../spec.md)

# A Tendy's change to Fallbacks or a role's models is reviewed on the maps canvas, editable before Change on the proposals card

**Why**: Brian, 5 Dec: the fallback maps canvas stays hand-editable; Tendies can also propose changes on it. After SET-07 a proposed Fallbacks change still reads as lines of words on the proposals card.

**What**: When a Tendy's set changes Fallbacks, or a role's models or accounts (which are written into Fallbacks), its row on the proposals card is the maps canvas showing the maps as they would be. The person may move, add or remove a step on it before Change on the proposals card, as on the page; those changes are held with the card's other edits and the Tendy hears them. On the page, the canvas still writes at once.

**How**:

- `FallbackMaps` (`apps/app/src/settings/fallbacks.tsx`) takes where its edits go: written at once on the page, held on the proposals card. The maps it starts from are the proposed ones, composed by `options.runs.compose` in `apps/daemon/src/settings/change.ts` and carried as a row of the settings question on the Tendy's proposals ask (SET-07).
- The held edit is the whole Fallbacks value, riding the `edited` reply of the card's one Send, and `decided` in `apps/daemon/src/settings/change.ts` writes it with the set; the `was` is the value read when the Tendy proposed.
- The letter words the change with the runs' lines (`options.runs.worded`), so "you proposed Opus then Sonnet, they set Sonnet only".

**How it is proved**:

- A Tendy's `roles.builder.models` change draws a proposals card whose row is the canvas with the proposed map.
- Moving a step on that canvas asks no `settings.change`; Change on the proposals card sends an `edited` reply with the moved map and the letter names the change.
- The page's canvas still writes at once (`apps/app/src/settings/fallbacks.test.tsx` passes unchanged).
- Each test under 2 s. The design look of the canvas inside the proposals card, wide and narrow.

**Ref**: [FG-11](../../fallback-graph/issues/11-settings-draws-accounts-and-models.md), `apps/app/src/settings/map-canvas.tsx`, `apps/app/src/settings/fallback-map.ts`.

## Comments

- 2026-12-07, Claude (Opus 5.5): built on main's proposal ask (SET-07 rebuilt), from the old c8ae9f75db on `backup/settings-option-c-pre-rebase`. The held set stays the Tendy's own (`settings-proposed/<tendy>`); `shownOf` in `apps/daemon/src/settings/change.ts` turns its role changes into one `models.ladders` row holding the Fallbacks `options.runs.compose` builds over the garden's maps as they read now, so the settings question carries a live Fallbacks row, several role changes share it, and a Tendy's set of Fallbacks whole is the same row, worded on the question by what each role would run (`options.runs.under`, each role's models and accounts under given maps; `served` now takes the maps to read). The `worded` kind of `ProposedRow` is gone: when the role changes cannot be composed (one moved since it was read), the question has no rows and its words say the set, and Change is refused as moved. The question's words keep the run lines, tries included, for Talk. On the card the row is the maps canvas through `HeldSettingRow`, titled by its label (`RowIn` titles a row that `standsApart`), with no Now line; a move, add or remove there is held as the person's edit and asks no `settings.change`. Keys inside held rows are the rows' own: `Decision` and `AskCard` leave them alone (`inHeldRows`), so the canvas's arrows and Enter move a card instead of stepping the options or sending. On Change an edited Fallbacks is written as the person left it in place of the role changes; untouched, the composed Fallbacks is written. The letter words a Fallbacks edit per role ("- Builder's models: you proposed Lamp small · high effort, they set Lamp large · default effort"), or, when every role runs as proposed, "- Fallbacks: they changed the maps you proposed, and every role runs on what you proposed". Tests: `compose.test.ts` (a models set and an accounts set stand as the composed Fallbacks row; an edited map is written and named in the letter; a moved card is written where put; Fallbacks whole waits, worded per role), `settingrow/held.test.tsx` (the card's Fallbacks row is the canvas with the proposed map, titled, no Now line; Move… on it asks no `settings.change`, marks the row, and Change sends the moved Fallbacks). Open: the design look of the canvas inside the card, wide and narrow, was not taken again on this base; an independent reviewer before landing.
- 2026-12-07, Claude (Opus 5.5): review fixes carried from the old 4d784a5c85. Its `runs` beside a waiting change's rows and its redraw are not carried: the held set is already the Tendy's own role changes, composed again over the garden's Fallbacks each time the card is stated and answered. What it proved now reads on main's guards: a map the person changed on the page meanwhile makes the answer "changed since it was shown", the card is stated again with their map beside the Tendy's, and Change there writes both; a change to the very models the Tendy read leaves the card in words alone and its Change refused as moved, the person's maps standing. The settings page heads a Fallbacks row with its group through the same `standsApart` that titles it in a board's `SettingRow` and on the card. Tests: `compose.test.ts` (both page edits meanwhile), `settingrow.test.tsx` (a board's Fallbacks row is titled).

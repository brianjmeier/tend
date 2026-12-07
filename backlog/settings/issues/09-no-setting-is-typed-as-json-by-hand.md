ID: SET-09
Status: in-review
Type: task
Created: 2026-12-05
Project: settings
Blocked by: SET-07, SET-10
Spec: [Settings](../spec.md)

# No setting is typed as JSON by hand: a JSON setting reads as code, and a Tendy changes it on the proposals card

**Why**: Brian, 5 Dec: settings only a toolkit or a setup needs, and settings in a box of JSON, must not be form rows only a hand can use; the JSON control should leave the human surface. Today `databases.checkout` is a JSON box on the page (`toolkits/databases/index.ts`), and a Tendy's critical change to it is refused as one it cannot word (`unwordedWords` in `apps/daemon/src/settings/change.ts`), so only a hand can change it.

**What**:

- A JSON setting's row shows what it holds as code, read only, on the page, on a board and on the proposals card. No box to type JSON in remains anywhere.
- A Tendy changes it with `settings.change`; the proposals card shows the value before and after as code, and Change on the proposals card writes it.

**How**:

- Delete the `json` branch of the field inside `SettingRow` (SET-10's successor to `Field` in `apps/app/src/settings/declared.tsx`) and the JSON `LongTextField` in `controlOf` (from `apps/app/src/settings/item-entry.tsx`, inside `SettingRow` since SET-10); the row draws a `CodeLine` of the value.
- Delete `unwordedWords` and the unworded refusal in `change.ts`. Every value `controlWords` cannot word reads as its JSON code: a `json` value, and an `mcpTools` field, which sits only in `mcpProxy.servers`, a machine's own setting that `changeRefusal` keeps from a Tendy already. `Line` loses its `unworded` member: an undeclared id never reaches `lineFor`, as `changeRefusal` refuses it first. `settings.read` already gives a JSON value whole and says it takes JSON (`fieldTakes`), so it does not change.
- The `json` kind stays on the wire (`packages/protocol/src/settings.ts`) for the maps' item fields (`apps/daemon/src/models/ladders.ts`), which the canvas edits, and for `machines.linked`, which its own rows draw.
- Subtract: the "json" test in `apps/app/src/settings/settings-page.test.tsx` "writing, per control" becomes a read-only check.

**How it is proved**:

- The Databases section draws `databases.checkout` as code with no text box.
- A Tendy's `settings.change` of `databases.checkout` lands on the proposals card showing before and after; Change on the proposals card writes it.
- A daemon test: a critical JSON change is no longer refused as unworded, and its letter line holds the JSON code.
- Each test under 2 s.

**Ref**: [SAFE-07](../../safety-databases/issues/07-the-databases-recipe-as-fields.md) gives the recipe real fields later.

## Comments

- 2026-12-07: built, on SET-07's rebuild over main's proposal ask. A JSON setting's row draws its value as a `CodeLine` through `JsonCode` (`apps/app/src/settings/json-code.tsx`), read only, with its copy press: the `json` branch of `Field` in `apps/app/src/settings/declared.tsx` and the JSON `LongTextField` in `controlOf` (`apps/app/src/settings/item-entry.tsx`) are gone, and with them the item entry's typed texts, `withTexts` and `parsed`, which only JSON used; an item's JSON field is code too and Save sends it as it was. The same row draws on the page, on a board and as a held row of the proposals card's settings question, whose "Now" line says the value as code. `controlWords` (`packages/view/src/setting-words.ts`) says a `json` value or an `mcpTools` field as its JSON code, and `valueWords` says nothing for Fallbacks, which what each role runs says. `unwordedWords` with its refusal is deleted from `apps/daemon/src/settings/change.ts`, and with it `Line`/`Lines`' `unworded` member: a line is a string, and a value with no words reads as one only the settings page shows. So a Tendy's `settings.change` of `databases.checkout` goes up on its proposals card, Change writes it, and the letter says what was proposed and set as JSON code. `settings.read` and the wire's `json` kind are unchanged. Tests: `apps/daemon/src/compose.test.ts` (a critical JSON change goes up on the card as code, Change writes the person's edit, and the letter holds both as JSON code; replaces the unworded refusal test), `apps/daemon/src/settings/change.test.ts` (a critical JSON setting waits, its line and row say it as code; a value with no words still waits), `apps/app/src/descriptions/parts/settingspage/settings-page.test.tsx` (the Databases section draws `databases.checkout` as code with no text box and no Save; an item's JSON field is code and is sent as it was; both replace typing tests), `apps/app/src/descriptions/parts/settingrow/held.test.tsx` (a held `databases.checkout` row shows Now and the proposed value as code, no text box, and Change sends it), `packages/view/src/setting-words.test.ts`. Each under 2 s. Open: no design look was taken on the kit page; real fields for the recipe stay with SAFE-07.
- 2026-12-07: review fixes. A Tendy's set naming a role, toolkit or board that is not offered (a Safety decision's role, say) is refused in words that name it, as the unworded check refused it before (`unofferedIn` in `apps/daemon/src/settings/change.ts`), and goes up on no card. JSON is said whole in the card's lines and the letter, never cut at 120 characters, and a held JSON row's "Now" on the proposals card is a `JsonCode` line of the whole live value (`apps/app/src/descriptions/parts/settingrow/held.tsx`), not markdown words. Tests: `compose.test.ts` (the unoffered role; the JSON test's recipe is over 120 characters), `held.test.tsx` (Now is code, whole, with no backticks), `setting-words.test.ts`.
- 2026-12-07: security review fix. `JsonCode` (`apps/app/src/settings/json-code.tsx`) draws a JSON value through `unseenEscaped`, the escaper the plain words use, so a Tendy cannot propose a value holding zero-width or bidi characters that reads on the proposals card as other than what Change writes. Each unseen character is written as its `\u` code, which inside a JSON string is the same character, so the code still parses to the value proposed and copies as valid JSON. Test: `apps/app/src/descriptions/parts/settingrow/held.test.tsx` (a held `databases.checkout` row whose proposed value holds a zero-width space and a right-to-left override reads with both as `\u` codes, and the code parses back to the value proposed). Under 2 s.

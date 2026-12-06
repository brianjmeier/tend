ID: SET-09
Status: ready-for-agent
Type: task
Created: 2026-12-05
Project: settings
Blocked by: SET-07, SET-10
Spec: [Settings](../spec.md)

# No setting is typed as JSON by hand: a JSON setting reads as code, and a Tendy changes it on the review

**Why**: Brian, 5 Dec: settings only a toolkit or a setup needs, and settings in a box of JSON, must not be form rows only a hand can use; the JSON control should leave the human surface. Today `databases.checkout` is a JSON box on the page (`toolkits/databases/index.ts`), and a Tendy's critical change to it is refused as one it cannot word (`unwordedWords` in `apps/daemon/src/settings/change.ts`), so only a hand can change it.

**What**:

- A JSON setting's row shows what it holds as code, read only, on the page, on a board and on the review. No box to type JSON in remains anywhere.
- A Tendy changes it with `settings.change`; the review shows the value before and after as code, and Save writes it.

**How**:

- Delete the `json` branch of the field inside `SettingRow` (SET-10's successor to `Field` in `apps/app/src/settings/declared.tsx`) and the JSON `LongTextField` in `controlOf` (from `apps/app/src/settings/item-entry.tsx`, inside `SettingRow` since SET-10); the row draws a `CodeLine` of the value.
- Delete `unwordedWords` and the unworded refusal in `change.ts`. Every value `controlWords` cannot word reads as its JSON code: a `json` value, and an `mcpTools` field, which sits only in `mcpProxy.servers`, a machine's own setting that `changeRefusal` keeps from a Tendy already. `Line` loses its `unworded` member: an undeclared id never reaches `lineFor`, as `changeRefusal` refuses it first. `settings.read` already gives a JSON value whole and says it takes JSON (`fieldTakes`), so it does not change.
- The `json` kind stays on the wire (`packages/protocol/src/settings.ts`) for the maps' item fields (`apps/daemon/src/models/ladders.ts`), which the canvas edits, and for `machines.linked`, which its own rows draw.
- Subtract: the "json" test in `apps/app/src/settings/settings-page.test.tsx` "writing, per control" becomes a read-only check.

**How it is proved**:

- The Databases section draws `databases.checkout` as code with no text box.
- A Tendy's `settings.change` of `databases.checkout` lands on the review showing before and after; Save writes it.
- A daemon test: a critical JSON change is no longer refused as unworded, and its letter line holds the JSON code.
- Each test under 2 s.

**Ref**: [SAFE-07](../../safety-databases/issues/07-the-databases-recipe-as-fields.md) gives the recipe real fields later.

## Comments

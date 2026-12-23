# The kit

The parts a description is drawn with. A description is literal OpenUI Lang
text whose root is a Stack:
`root = Stack("row", [Press("Open", "plus", @Do("Open a new garden beside this one."))])`. This package reads
it without React (`readDescription`, `problemsIn`). `apps/app/src/descriptions`
draws it. `apps/app/src/kit` is a different thing: the app's hand-written
primitives.

## Seeing it

`bun run dev:kit 5433` (any free port) shows the kit page with no daemon.
Add `?appearance=dark` for dark. It is never part of `build:page`.

## Adding a part

Say the part is `Gauge`.

1. `packages/kit/src/parts/gauge/gauge.ts`: `export const Gauge = part({ name, description, props, controls, signed, sample })`.
   - `description` is one line saying what the part is. Description writers read it.
   - `props` is a `z.object`. Its key order is the order of the part's arguments.
   - `controls` names the word of the control the person presses for each
     action prop, and nothing else: `shown("Keep it held")` for a word the
     kit fixes, or `namedBy("word")` for a words prop that holds it (a
     Press's word, a Confirm's yes). A control the person sets rather than
     presses says the kind of value it sets: `sets(namedBy("name"), "words")`,
     with `"words"`, `"whole number"`, `"on or off"`, `"list"`, `"said"`
     (words written, then a press) or `"secret"`. A field whose value must be
     one of its options says where they are: `oneOf(namedBy("name"), "options")`,
     and the daemon refuses a value that is not one of them. A field is named by its
     label. A part with no action has `controls: {}`. The daemon tells a Tendy
     this word, and the drawing shows it; neither keeps a copy.
   - What the Tendy is told, word for word:

     | Control        | Told                                                                                                         |
     | -------------- | ------------------------------------------------------------------------------------------------------------ |
     | a press        | `The person pressed "Ship it" in your garden: Ship the kitchen now.`                                         |
     | words          | `The person set "Table" to "charges" in your garden: Use this table for the migration.`                      |
     | one of         | `The person set "Theme" to "Dark" in your garden: Use the theme the person chose.`                           |
     | words, emptied | `The person emptied "Table" in your garden: Use this table for the migration.`                               |
     | whole number   | `The person set "Retries" to 3 in your garden: Retry the migration this many times.`                         |
     | on or off      | `The person turned "Starts work by itself" off in your garden: Start work by yourself, or wait to be asked.` |
     | list           | `The person set "Reviewers" to "reed", "moss" and "iris" in your garden: Ask these Tendies to review.`       |
     | list, emptied  | `The person emptied "Reviewers" in your garden: Ask these Tendies to review.`                                |
     | said           | `The person wrote "Yes, tonight" and pressed "Add" in your garden: Answer the remark.`                       |
     | secret         | `The person set "Key for Codex" in your garden, and its value is kept from you: Keep the new key.`           |

     A secret's value never leaves the page: its drawing hands on only that
     it was set, and the daemon refuses a press that carries one. A value is
     told whole, and one longer than a description may be is refused whole.

   - A part that holds other parts has a `children` prop made with
     `holdsAny` (any part) or `holdsOnly(Column, ...)` (only those). That one
     prop is how the kit knows what the part holds. A part without `children`
     holds nothing.
   - `sample` is `{ text, narrow }`. `text` is a description that uses the
     part, rooted in a Stack. The kit page draws it, and a test requires it to
     have no problems. Set `narrow: true` to show it a second time in a 360px
     box, for a part whose layout changes with its width.
2. `parts/gauge/gauge.signature.ts`: `export const SIGNED: Signed = [["value", 1], ...]`. Give every prop the current `KIT_VERSION`.
3. `parts/gauge/gauge.test.ts`: what the kit says about the part. Use `said` from `../../said` and `inStack` from `../../test-support/stack`.
4. Add `Gauge` to `KIT` in `src/kit.ts`.
5. `apps/app/src/descriptions/parts/gauge/gauge.tsx`: `export const DrawnGauge = drawn(Gauge, ({ props, held }) => ...)`. Write `gauge.test.tsx` beside it, using `drawnFrom` and `problemsOf` from `apps/app/test-support/descriptions/seen`.
6. Add `Gauge: DrawnGauge` to `DRAWINGS` in `apps/app/src/descriptions/drawn.tsx`, in the same place it has in `KIT`. A part with no drawing does not compile.

You don't need to change anything else. The kit page lists the new part by
itself, and `index.ts` does not need it.

## What a description may say

- Parts, strings, numbers, booleans, arrays, names of other statements, and
  `@Do("sentence")`. Nothing else.
- `@Do` holds the whole sentence its Tendy is told when the person presses
  it, written so the Tendy can act on it:
  `@Do("Run the migration of the charges table now.")`, not `@Do("run")`.
  Nothing shortens it on the way. A `@Do` that says nothing refuses the whole
  description.
- A `$variable`, `Query`, `Mutation`, condition, operator, field read, or any
  action but `@Do("sentence")` refuses the whole description. It is not drawn, and
  every reason is listed. A missing root, a root that is not a Stack, and an
  empty text are refused the same way.
- The text is refused whole if it goes past any of these limits:
  - brackets nested more than 64 deep (`DEEPEST`);
  - more than 500 statements (`MOST_STATEMENTS`);
  - more than 2000 parts once names are followed (`MOST_PARTS`);
  - parts nested more than 32 deep once names are followed (`DEEPEST_PARTS`).
- `Reports`, `Archived` and `Settings` belong to Tend's own screens (`OWN_PARTS` in
  `src/kit.ts`). Only a description Tend ships names them: a garden's
  description that names one is refused at write, and one already kept is
  drawn without it, with the refusal listed under it. `problemsIn` is a
  garden's check; `shippedProblemsIn` is the check of what Tend ships.
- An unknown part, wrong words, a child its parent does not hold, a name used
  but never written, and a statement nothing reaches leave only that part or
  statement out. The rest is drawn, and each one is listed under it.
- Each `Problem` names where it is:
  - `{ about: "part", statement, part, message }` for a part inside a statement;
  - `{ about: "statement", statement, message }` for a whole statement;
  - `{ about: "text", message }` for the whole description.

## Rules

- **Props only grow at the end.** A stored description names props by
  position. Removing, reordering or inserting a prop changes what old
  descriptions mean, and `kit.test.ts` fails if you do. To add a prop, put it
  last and record it as `["prop", KIT_VERSION + 1]`. Then raise `KIT_VERSION`
  in `src/version.ts`. The test's message says what to write. An appended
  prop is required, so a stored description written by an older kit may no
  longer read. It is not migrated: it is shown with its problems, and its
  Tendy is told to write it again, since a description is cheap for its writer
  to redo. A new part does not raise `KIT_VERSION`.
- **Props are required.** Do not use `.optional()` or `.default()`. A
  description says everything it means.
- **Container, not window.** A part's look changes with the room its container
  gives it (`@container` plus `@min-[...]/name:`), never with the window's
  width (`md:`, `lg:`). The same part can sit in a wide page or a narrow
  column.
- **Nothing is cut.** A word or a sentence wraps when its container is narrow:
  no ellipsis, no line clamp, no clipped overflow, in any part. A control
  keeps its short word, and the whole sentence its action tells shows in the
  app's tooltip and is the control's description. The seal bed's kit row
  draws every sample at 360 px and at 200 px in WebKit and fails if anything
  is cut (`bun run test seal`).
- **A Press has a glyph and a word, always.** A new pressable part does the
  same.
- **A part that takes an action uses `Do.ref` for the prop**, and names that
  control's word in `controls`. Its drawing draws the press from
  `press("prop")` (or a field from `set("prop")`), which brings the word and
  the whole sentence with it.
- **Children go through `held`.** `held(props.children)` draws only the
  children that will draw. It returns `null` when none will, so a part that
  lays out children writes `held(props.children) ?? <Nothing />`.
- The drawing takes all its words from the description and the part, except
  its empty states and the words of controls that carry no action ("Nothing
  here.", "Change"), which it fixes in one constant in that part's drawing.
  It reads no clock, timer or global.

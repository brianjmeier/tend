ID: AFTER-76
Status: done
Landed: 409a1be45b
Type: bug
Created: 2026-11-29
Project: upkeep
Spec: [After the first install](../spec.md)

# A borderless field in a box of its own shows where the focus is

**Why**: After the kit's fields and seven beside them got the one focus ring (AFTER-72), eight fields are left that draw no border themselves and sit in a box that draws it: the composer, the palette's search, the folder picker's path, the model picker's search, the comment on a diff, a Settings entry's field, the number field and the combobox's search. Each names `outline-none` and its box shows nothing when the field has the focus, so only the caret says where the keyboard is. This is the third round of the same finding, so it is one rule to decide, not eight patches.

**What**: One rule for a field whose box draws its edge, stated once and held by a test over every such field. Brian picks the look first:

- the box draws the one ring while its field has the focus (also the composer's box in the Tendy's bubble); or
- that, except where the field is the only one on a surface that opened for it (the palette, a picker's search), where the caret is the mark; or
- leave them: the caret is the mark in a box of its own.

**How it is proved**: A test that finds every field naming `outline-none` and fails unless its box follows the rule picked; one row in the layout bed (`native/shell/tests/seal/laid.ts`) for the composer in the real web view.

**Ref**: AFTER-72, FD-R173, FD-R174. `apps/app/src/composer/composer.tsx`, `kit/palette.tsx`, `kit/folder-picker.tsx`, `kit/route-picker.tsx`, `kit/number-field.tsx`, `transcript/diff.tsx`, `settings/item-entry.tsx`, `descriptions/parts/combobox/combobox.tsx`.

## Comments
2026-11-29: filed from the fix round of AFTER-72; not checked by eye whether any of the eight boxes already shows a mark another way.
2026-11-29: Brian picked "The box draws the ring", the composer's box in the bubble too. Being built on `brian/night-frame19` from main.
2026-11-29: built and reviewed on `brian/night-frame19`; nothing blocks. A short fix round is running (FD-R197).
2026-11-29: the fix round on `brian/night-frame19` is done and rebased onto main; the whole suite is next.
2026-11-29: on main (eb0bd0ff7b) after a green whole suite: nine borderless fields' boxes draw the one ring, and a test reads every field. Not yet looked at by eye, the composer in the Tendy's bubble above all.
2026-11-30: 23 fields that named the kit's ring drew none, for `outline-none` beside it writes none into the ring's style under Tailwind 4 (FD-R205). On main (409a1be45b): a test that fails on any field that draws its own ring and turns its outline off, then the class removed from the 23; types, the app's tests and the seal bed green. Not yet seen in the installed window.

- 4 Dec: closed as landed. Brian, 4 Dec: "Close those 51." Evidence: 409a1be45b; with eb0bd0ff7b.

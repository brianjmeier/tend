# DK-10 — Half the desk's classes never compile: a `[` in code swallows the rest of the file

ID: DK-10
Status: in-review
Status was: built — evidence below
Created: 2026-09-10
Type: bug
Priority: unprioritized
Blocked by: none
Spec: [Feature context](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)

## Motivation

Found on 2026-09-10 while shooting DK-03's evidence: the desk's file region stands its tree
*above* the editor at every width, though `worker-desk.tsx` asks for them side by side past 480px.
The same stacking is visible in DK-01's and DK-02's evidence, so it has been there since the
regions were built and no one read it as a fault — it looks like a deliberate narrow layout.

It is not. The class that would put them side by side is never compiled.

## Problem

A context's utility sheet is compiled from candidates extracted by `tailwindCandidatesFrom`
(`apps/daemon/src/contexts/context-view-styles.ts:182`). That extractor tracks `[` / `]` depth so
an arbitrary value survives, and **flushes a token only while the depth is zero**:

```ts
for (const character of content) {
  if (character === "[") brackets += 1
  if (character === "]" && brackets > 0) brackets -= 1
  if (brackets === 0 && (character === '"' || … || /\s/.test(character))) flush()
  else token += character
}
```

The depth is counted over the **whole file**, and nothing in a `.tsx` file keeps `[` for class
strings. An ordinary array literal opens the depth and holds it open for as long as it lasts:

```
examples/contexts/brian/lib/worker-desk.tsx:641   const everyRegion: readonly DeskRegion[] = [
examples/contexts/brian/lib/worker-desk.tsx:885   ]
```

Lines 641–885 are **244 lines — the whole regions array**, and every class name inside them is
swallowed into one unflushed token. So none of the file, board or conversation regions' classes
reach the sheet. Proof, against the file as it stands:

```
$ bun -e '…tailwindCandidatesFrom(worker-desk.tsx)…'
@container/desk        => true      # line 897, outside the array
@container/files       => false     # line 649, inside it
@min-[480px]/files:flex-row  => false
```

and in the built sheet (`packages/renderer/public/fixture-views/brian-workers.js`) the only
container rules are `@container desk (…)`. The name `files` is never declared, so **every**
`@min-[480px]/files:*` and `@min-[760px]/files:*` utility is dead, and the region falls back to
its `flex-col` base. Two other ranges are swallowed the same way: 289–301 and 618–634.

The extractor's own comment (`context-view-styles.ts:191-196`) already records a *different*
symptom of a broken sheet — an unbalanced `{` that made Chromium drop the rules after it, "the
Worker desk stacked at any width". The bracket counter is the second cause of the same visible
fault, and it is silent: nothing fails, nothing warns, the classes simply are not there.

## Outcome

A class written anywhere in a scanned file reaches the sheet. The desk's file region stands its
tree beside the editor past 480px, as its classes say.

## Acceptance criteria

- [x] `tailwindCandidatesFrom` extracts `@container/files` and every `@min-[480px]/files:*`
  utility out of `worker-desk.tsx` as it stands, array literals and all.
- [x] A regression test over the real sources (the shape of the existing scan test at
  `context-view-styles.test.ts:570`) asserts that a class inside an array literal, a generic
  (`readonly Foo[]`) and an index expression is a candidate — a fixture file that would have
  failed before.
- [x] Arbitrary values keep working: `w-[220px]`, `@max-[1000px]/desk:max-h-[30dvh]`,
  `[&>*]:min-w-0` and a bracketed value carrying a quote all still compile. Say what the bracket
  counter was for and what replaces it — a quote or newline resetting the depth is the smallest
  fix, but check it against the cases the counter was added for before choosing.
- [x] The built sheet for the Workers view declares `container-name: files` and carries the
  `flex-direction: row` rule; evidence at 1440×900 shows the tree beside the editor.
- [x] Whatever else the fix reveals is listed, not silently absorbed: this makes ~250 lines of
  classes real for the first time, so the desk may need honest layout fixes afterwards. Those are
  this ticket's, and each gets a line in the comments.

## Open questions / prerequisites

None. It is behind DK-01…DK-03 only in the sense that it changes how their layouts *look*; the
fix itself touches one daemon module and its tests.

## Comments

2026-09-10 — Opened from DK-03's evidence round. DK-03's screenshots
(`../evidence/dk-03-cue-marks.png`, `../evidence/dk-03-selection-bubble.png`) show the stacked
tree; that is this bug, not DK-03's surface. Re-shoot them when this lands.

2026-09-10 — **Built.** Branch `claude/dk-10-classes-that-compile`, stacked on
`claude/dk-03-file-surface` so the layout it makes real is the desk as it now stands.

### The fix

**A line break flushes the token and clears the bracket depth.** The depth was counted over the
whole file, and a candidate never spans a line, so a newline is the boundary that can never fall
inside one. Within a line the counter still does its job: `before:content-[';']` stays one token,
and a declaration delimiter smuggled into an arbitrary value is still rejected whole — which is
what the counter was added for (`context-view-styles.test.ts`'s "a bracketed token carrying a
brace never reaches the sheet"). That test, and the quoted-punctuation one beside it, pass
unchanged: both fixtures are single lines.

I considered resetting on a quote as well, and rejected it: a quote inside an arbitrary value is
the value's (`content-[';']`), which is exactly why the existing code guards the quote check with
`brackets === 0`.

Proof, against the file as it stands:

```
@container/desk               => true    (line 897, outside the array — true before too)
@container/files              => true    (line 649, inside it — false before)
@min-[480px]/files:flex-row   => true    (false before)
@min-[760px]/files:w-[220px]  => true    (false before)
@max-[1000px]/desk:max-h-[30dvh] => true (false before)
```

and the built sheet now carries `@container files (width >= 480px)` and `(width >= 760px)`
alongside the two `desk` rules it already had.

### What it revealed

**One honest fix was needed.** The lens line is a CodeMirror *block widget*, so it is as wide as
the longest line of the file — which nobody noticed while the file region spanned the whole desk.
With the tree beside the editor the editor is ~570px, and the lens line's verbs, the one dismissal
among them, sat past its right edge. They now follow the agent's words instead of being pushed to
the far end.

I tried pinning the row to the visible left edge (`position: sticky`) and backed it out: it makes
the wide desk nicer and the phone strictly worse, because a row wider than the editor can then
never be scrolled to. **A lens line wider than a narrow editor is [DK-06](./06-ipad.md)'s** — the
touch sizes and the wrap belong with the rest of that round, and it is no worse today than it was
before this ticket.

*(2026-09-10, from DK-06: both are done. The row wraps inside a cap the scroller writes as
`--tend-lens-max`, which is the answer to the same finding as this one — a block widget is laid out
against the document's width, so only the scroller knows how wide the reader's box is. Sticky
stayed backed out; wrapping means the row is never wider than what can be seen, so there is nothing
to scroll to.)*

Nothing else broke. `bun run test:ui` is 1319 pass / 2 fail, both the known
`tend-view-runtime.test.ts` 5s timeouts that also fail on `main`.

### Evidence

- [`dk-10-beside.png`](../evidence/dk-10-beside.png) — 1440×900: the tree beside the editor, as
  `@min-[760px]/files:w-[220px]` has always asked for.
- [`dk-10-beside-1024.png`](../evidence/dk-10-beside-1024.png) — 1024×768: the 480px rule, the
  196px tree, and the desk still holding three regions.

[DK-03](./03-file-surface.md)'s two shots were re-taken on this branch, since the layout they were
taken against is now the real one.

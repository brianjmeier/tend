# DK-10 — Half the desk's classes never compile: a `[` in code swallows the rest of the file

ID: DK-10
Status: ready-for-agent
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

- [ ] `tailwindCandidatesFrom` extracts `@container/files` and every `@min-[480px]/files:*`
  utility out of `worker-desk.tsx` as it stands, array literals and all.
- [ ] A regression test over the real sources (the shape of the existing scan test at
  `context-view-styles.test.ts:570`) asserts that a class inside an array literal, a generic
  (`readonly Foo[]`) and an index expression is a candidate — a fixture file that would have
  failed before.
- [ ] Arbitrary values keep working: `w-[220px]`, `@max-[1000px]/desk:max-h-[30dvh]`,
  `[&>*]:min-w-0` and a bracketed value carrying a quote all still compile. Say what the bracket
  counter was for and what replaces it — a quote or newline resetting the depth is the smallest
  fix, but check it against the cases the counter was added for before choosing.
- [ ] The built sheet for the Workers view declares `container-name: files` and carries the
  `flex-direction: row` rule; evidence at 1440×900 shows the tree beside the editor.
- [ ] Whatever else the fix reveals is listed, not silently absorbed: this makes ~250 lines of
  classes real for the first time, so the desk may need honest layout fixes afterwards. Those are
  this ticket's, and each gets a line in the comments.

## Open questions / prerequisites

None. It is behind DK-01…DK-03 only in the sense that it changes how their layouts *look*; the
fix itself touches one daemon module and its tests.

## Comments

2026-09-10 — Opened from DK-03's evidence round. DK-03's screenshots
(`../evidence/dk-03-cue-marks.png`, `../evidence/dk-03-selection-bubble.png`) show the stacked
tree; that is this bug, not DK-03's surface. Re-shoot them when this lands.

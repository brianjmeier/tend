ID: LINK-5
Status: done
Landed: f0ce434eea
Type: task
Created: 2026-12-22
Project: machines

# A linked machine's listing costs what changed to land, not its whole size

**Why**: Since LINK-2 a linked machine sends only the fields that changed, but
the reader still handles the whole listing each time (`listingIn` and `keep` in
`apps/daemon/src/machines/listings.ts`). For one changed line it:

- decodes every row: 1.4 to 1.8 ms for 2.8 MB, 10 to 12.5 ms for 5.3 MB.
- writes both the old and the new listing out as text to compare them: 0.8 to
  3.3 ms.
- saves the whole listing as one part of the state document: 5 to 12 ms.

Those are from a bench on a fast laptop. On a daemon at work, the state landing
took 97 and 158 ms in two logged stalls, and it is named in most stalls of a
second or more.

**What**:

- A row that did not change is not decoded, compared or saved again. A change
  that is applied keeps the rows and sections it did not touch as the same
  objects, so they can be told apart without reading them.
- What is shown never waits longer than today, and a listing read before a
  restart is still shown after it.
- `placed` still answers only once its line is saved.

**Do with LINK-6**: the reader rests in proportion to what a landing takes, so
a cheaper landing alone makes it redraw more often.

**Done**: a listing is kept by its rows, one part of the state document each
(`apps/daemon/src/machines/kept-listings.ts`), and a landing saves only the
parts that differ from what was last saved. A row decoded once is not decoded
again while the change that lands leaves it alone. A listing the release before
kept whole still shows, and the first listing that lands after it replaces it.

One changed line, on a real database, before and after:

| Listing                          | Saved             | Rows decoded | To land          |
| -------------------------------- | ----------------- | ------------ | ---------------- |
| 2.8 MB, 80 Tendies               | 2,836 KB to 11 KB | 80 to 1      | 16 ms to 0.35 ms |
| 4.9 MB, 80 Tendies               | 4,888 KB to 21 KB | 80 to 1      | 23 ms to 0.33 ms |
| 3.7 MB, with 3,000 archived ones | 3,660 KB to 11 KB | 80 to 1      | 20 ms to 0.44 ms |

The machine was busy with other work, so the times are rough. The sizes and
counts are exact.

**What is left**: in nine copies of a real listing, about 97 in 100 of the
values that changed were only the time a listener last looked. A quarter to a
third of the rows changed each time for that alone, so a landing there may
still save 200 to 700 KB, an estimate from those copies. Showing such a change
without saving it would remove most saves.

**How to verify**:

- With a listing of several megabytes, a change to one line saves less than
  100 KB and decodes one row.
- A daemon stopped right after a listing landed shows a listing it can read
  when it starts, and catches up.
- A state document from the release before still opens, and its listing shows.
- `bun test apps/daemon/src/machines apps/daemon/src/compose-far.test.ts`

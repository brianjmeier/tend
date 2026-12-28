ID: LINK-6
Status: done
Landed: c965f6535b
Type: task
Created: 2026-12-22
Project: machines

# The rest between two listings of a linked machine counts what drawing them costs

**Why**: After each listing the reader rests for ten times as long as it took to
land, two seconds at most (`rest` in `apps/daemon/src/machines/listings.ts`).
That counts reading and saving it, not making the window's data from it
(`latestAt` in `apps/daemon/src/serve/data-lines.ts`), which runs later and can
cost more. In a bench where a listing took 10 ms to save and 200 ms to draw, the
reader landed 1.5 a second where it used to land 0.45, and used 24% of a core
instead of 8%.

**What**:

- A linked machine that never stops changing takes a bounded share of the
  reader's main thread, drawing included, whatever each part costs.
- One change after a quiet spell still shows at once.
- A call that waits for a listing still ends the rest.
- A listing is never held back for more than two seconds.

**Do with LINK-5**, which makes landing cheaper and so shortens the rest.

**Done**: the rest is ten times what the listing took to land and what making
the window's data last took, two seconds at most. A listing that shows nothing
new, or lands while no window is open, is not charged for drawing.

The old rest counted drawing only by chance: a window that kept up drew before
the landing's clock was read, and one still taking its last line drew after it.
In a bench of 20 seconds with 2.8 MB listings, ten changes a second and a window
that draws late:

| To save and to draw |              | Before LINK-2 | With LINK-2 | Now    |
| ------------------- | ------------ | ------------- | ----------- | ------ |
| 10 ms and 200 ms    | of a core    | 11%           | 44%         | 10%    |
|                     | chat, median | 1,879 ms      | 462 ms      | 299 ms |
| 150 ms and 200 ms   | of a core    | 15%           | 17%         | 13%    |
|                     | chat, median | 2,009 ms      | 300 ms      | 299 ms |

Two seconds at most also means that a listing costing more than 200 ms takes
more than a tenth of the thread, as in the second row.

**How to verify**:

- In a bench at 10 ms to save and 200 ms to draw, and at 150 and 200 ms, the
  reader uses no more of a core than before LINK-2, and opening a chat stays
  under 400 ms at the median.
- `bun test apps/daemon/src/machines apps/daemon/src/compose-far.test.ts
tests/acceptance`

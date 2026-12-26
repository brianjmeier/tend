# How long computer use takes on Linux

The tables were measured before Tend sent keys only on a proof. From behind it sends
none any more, so their rows for `key`, and for text in Electron, say how it was.

Measured on 23 December 2026 with [`bench.ts`](bench.ts). **Old** is the first
Linux version, `285dea180`, which sent an action and said no more. **New** is the
version on the allowed apps, before `e49147a8e`. It checks whose the window is
around each action and tells what changed after it.

Times are milliseconds: the median, where the slowest tenth starts, and the
slowest. In brackets is the median of each of the two runs, so the gap inside a
bracket is noise.

## The same calls

Nine calls, 40 rounds each: list, look, click, type, key, set, look, click, look.

|          | Old                        | New                        |
| -------- | -------------------------- | -------------------------- |
| Behind   | 144 / 164 / 189 [150, 138] | 576 / 629 / 645 [594, 561] |
| In front | 169 / 188 / 240 [158, 173] | 546 / 594 / 634 [552, 540] |

Old refused the key behind, so there it did eight of the nine.

One call in a GTK window, the median of 20 rounds each:

| Call    | Old behind | New behind | Old in front   | New in front |
| ------- | ---------- | ---------- | -------------- | ------------ |
| windows | 2          | 8          | 1              | 2            |
| look    | 42         | 50         | 48             | 46           |
| click   | 5          | 128        | 11             | 137          |
| type    | 8          | 52         | 7              | 46           |
| set     | 6          | 50         | 6              | 50           |
| menu    | refused    | 179        | worked 2 of 20 | 165          |
| key     | refused    | 138        | refused        | 129          |
| scroll  | refused    | refused    | 106            | 106          |
| drag    | refused    | refused    | 534            | 538          |

New is slower call for call. Of the 432 ms more for nine calls behind, about 290
are the driver reading the window ten times instead of three, about 90 the pause
before a second reading and Tend's own work, and about 55 the 43 questions to the
helper. The three are worked out from the parts of each call.

## The same job, done and known to be done

List, look, fill a field, press a button, know the result. Behind, 40 rounds each.
Old looks after each action. New looks only where the answer did not tell.

|          | Old                                           | New                                           |
| -------- | --------------------------------------------- | --------------------------------------------- |
| GTK      | 116 / 134 / 155 [107, 127], 5 calls, known 40 | 164 / 184 / 194 [155, 166], 4 calls, known 40 |
| Electron | 418 / 472 / 475 [416, 428], 6 calls, known 0  | 733 / 820 / 910 [659, 774], 5 calls, known 40 |

Old could not type into Electron from behind, so it never did that job, and its
time compares with nothing.

## What was decided

When the first reading after an action shows no change, Tend waits 40 ms and reads
once more. That costs about 80 ms on such an action in GTK, and stays: a change
that is missed costs the Tendy a whole look.

## How it was made

Debian 13 on arm64 in Docker on a Mac, Xfwm4 on X11. Each run had a fresh desktop
from the same image, two fixed CPUs and 3 GB. Runs went old, new, new, old. Each
began with at least half of the Mac's CPU idle. One in which that fell to 9% was
made again, and in the others it never fell below 41%. The time of a call is the
toolkit's own, from the call to its answer.

## What it cannot show

- The windows are small and quick, with about 90 rows. A real app takes longer to
  read, and nothing here says how often one shows a change late.
- It ran on arm64 and in containers. x64 and a computer of its own were not tried.
- The app was already open. Opening one was not measured.
- The time a model takes for each call is not in it, only how many calls there are.

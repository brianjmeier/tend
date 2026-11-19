# The composer: what is ported from the old Tend, and what T3 Code adds on top

Rewritten 18 November 2026, after you ruled: "you should be porting
all the features of our composer completely, please, dont buld from
scratch leaving stuff behind, specially when things are not part of
the station -> garden migration. Like this and settings and others."

The first version of this page compared T3 Code with the rebuild's
thin composer and called much of the gap "take from T3 Code". That
was the wrong base. The base is the old Tend. This page has two
parts: the port, which is owed and is being built now, and the
short list of what T3 Code does past the old Tend, which waits for
the QA as you said.

## Part 1. The port

Every behaviour of the old app was listed against the rebuild:

| | Composer and conversation | Settings | Everything else | All |
|---|---|---|---|---|
| Behaviours listed | 108 | 27 | 42 | 177 |
| Carried | 24 | 4 | 8 | 36 |
| Carried with less | 22 | 2 | 7 | 31 |
| Missing | 55 | 11 | 18 | 84 |
| Changed by a ruling of yours | 7 | 10 | 8 | 25 |

One row could not be settled by reading. Of the 25 changed by a
ruling, 17 are the change from stations to gardens and each has its
replacement built, except a page that lists roles and templates.
The other 8 are things you dropped or deferred (the file explorer,
Ogidoc, shape diagrams, a Tendy's script on a page, the phone).

So 115 behaviours are owed. They come over in 21 slices, ordered by
what you would miss in the first hour. Each starts from the old
files, not from a blank page.

| # | Slice | What comes back |
|---|---|---|
| 1 | Your words at once | Your message as its own row the moment you send, a clock while it travels, tried again at 1, 2, 4, 8 and 15 s, "Not delivered" on the row with Retry and Delete |
| 2 | Live replies | Words, thinking and tools paint as they are written; the page stops re-reading fifty rows every second |
| 3 | What the Tendy did | Thinking rows, tool rows that open to their arguments and result, "Message to X", the reply cut short, the compaction divider, a switch of program drawn as one |
| 4 | Files | Attach, paste, drop, limits, chips; a long message sent as a file |
| 5 | The box remembers | The draft kept by the daemon, ⌘S to set a message aside, ↑ ↓ for what you sent, ⌥↑ ⌥↓ for effort, ⌘↵ and Tab to queue |
| 6 | The line under the box | Context %, tokens per second, the program's status line, the usage limit and when it resets |
| 7 | Long conversations | Load earlier and newer, keep your place, "show the rest" of a cut row, the full content of a very large one |
| 8 | The queue | "Steer now" and take back one queued message |
| 9 | Commands | The `/` menu with the program's own commands, `/compact`, `/reload`, `/model`, `/effort`; `@` to name another Tendy; Tendy names as links |
| 10 | Go back to a message | The pencil on your message and `/fork`: rewind to that point |
| 11 | Files handed to you | The given-file card, the downloads shelf, file links that open on the Tendy's machine |
| 12 | Review notes | Notes on a diff's lines, gathered into the draft |
| 13 | Program extras | Pi's widgets above and below the box, the skills line, "Continue", "Revive" |
| 14 | Mail rows whole | Where a letter came from, "waiting" and "Steer now" on it, a board comment with its place |
| 15 | Picker extras | Search, recent models first, how old a program's list is |
| 16 | Settings | Updates, accounts and sign-in, daily resets, what a ladder does on a warning and a refusal, agent sign-ins per machine, proxied servers, the keyboard list |
| 17 | Keys and panes | ⌘W, ⌘1…9, ⌘B, split panes, open beside, a board in its own window |
| 18 | Notifications | A desktop notice when a Tendy asks; opening it lands on the letter |
| 19 | Terminals | Attach to a Tendy's terminal |
| 20 | Archive and palette | Clear all, read an ended conversation, recents kept across reloads |
| 21 | Health page | The daemon's health and its grouped log |

Slice 2 is being built now, with the opening half of slice 3.
Slices 1, 5 and 8 need little from the daemon and follow it; the
rest of 3, and 7 and 14, stand on 2.

Three things the first version asked you are answered by the old
Tend, so they are no longer questions:

- **Where a draft is kept:** in the daemon, as the old app does.
- **Whether you choose steer or queue:** you do, as before. Enter
  steers, ⌘↵ or Tab queues. The rebuild had taken that choice away
  with no ruling behind it.
- **A new library for the box (Tiptap):** not needed. The old `/`
  and `@` menus work in a plain box and come over as they are.

## Part 2. What T3 Code does past the old Tend

After the QA, on top of the port. Each is written with Tend's own
rows and kit; T3 Code's licence (MIT) allows copying, but only a few
small pieces of logic can be taken whole.

| What you get | What the old Tend has | What T3 Code adds |
|---|---|---|
| Compacting before a cold send | A percent you choose, for Pi only, and a divider that opens to the summary | The send press itself says "Compact and send" with how much it will summarise, and the divider says "182k → 24k tokens". Made to work for every program that can compact on request |
| The send press says what it will do | One press | "Send", "Steer", "Queue", "Compact and send", "Update queued message" |
| Edit a queued message | Take back and steer now | Edit it in the box and put it back in its place |
| One line of live thought | Thinking folded under "Thinking" | The current thought's heading as one line above the work, opening to the whole |
| A run of tools as one sentence | A row per tool | "Read 4 files, ran 2 commands", with a mark when one failed |
| Context warnings | Context % always in view | Amber at 80%, red at 90%, a tick where the program compacts by itself |
| Quote a passage of a reply | Notes on a diff's lines | Select any words of a reply, add a note, and it rides with your next message; pressing the chip scrolls back to the passage |
| ⌘⇧V | A long paste becomes a file | Paste as plain text, never as a file |
| Find in a conversation | Nothing | A find bar |
| Copy a message | Nothing | Copy as markdown |
| Typing or pasting anywhere lands in the box | Nothing | Focus follows |
| A very long conversation stays fast | Pages of rows | Only the rows in view are drawn |

Left out on purpose: one message to several models at once, naming
a model inside a message, themes imported from another editor,
voice input, and its fonts and button styling.

Where Tend is ahead and nothing changes: context % and tokens per
second always in view, ladders and the program's own choice in the
picker, stop with its words coming back, comment threads that last,
asks with consequences and a lean, mail from another Tendy folded
to a line.

**The order:** Part 1 now, two builders at a time, beside the
release. Part 2 after the QA.

**Settled on 18 November:** the desk's file editor went with the
file explorer, and the freehand pen stays, since comments draw
marks with it.

**Also settled on 18 November:** nothing from "left out on
purpose" is wanted. Your QA starts after all of Part 1. A
program's own question (Claude Code's or Pi's) becomes a Tend ask,
shown on the board's needs-you list and in the conversation; it is
slice 22.

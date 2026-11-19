# A proposal for you to read: what the composer takes from T3 Code

Written 18 November 2026 from what you asked that day: T3 Code's
composer "is just so good I want to copy a lot of it", "we need to
stay critical", and "propose everything that we can just grab
instead of reinventing the wheel". Nothing here is built. You asked
for it to be built after the QA of the first release.

**Corrected the same evening, and to be rewritten.** You pointed
out that the old composer already streams replies, and ruled that
every feature of the old composer comes over complete, with nothing
left behind. This page was written against the rebuild's thin
composer, so several rows below are not T3 Code's to give: the old
Tend already shows a message at once, streams the reply, takes
files and drops, keeps drafts and history, and fills the line under
the box. Read the table as "what the rebuild lacks", not "what T3
Code adds". A full list of what the old app does and the rebuild
does not is being made; this page is rewritten from it, with T3
Code's ideas only where they go past what the old composer does.

You also said of "Compact and send": "this is also something we
have but the ui on t3 is better and we only do it for pi". So that
row is three things: the old rule carried over (compact from a
chosen percent full, when the cache has gone cold), made to work
for every program that can compact on request, and shown T3 Code's
way (the send press says "Compact and send" with what it will
summarise, and a divider afterwards says before and after).

It comes from a reading of T3 Code's public source (the commit of
18 November) against the rebuild's composer and conversation. Your
installed T3 Code is a beta and may be ahead of that source;
everything you named was found in it.

## What can be grabbed, in one paragraph

The licence allows it: T3 Code is MIT, so its code may be copied
into Tend as long as its copyright line and notice go with each
copy. In practice little of it can be pasted. Its composer is about
17,000 lines across five files, built on its own state stores, its
own server's data, its own design tokens and a translation wrapper
around every word. What transfers whole is the small logic with no
ties: the rule for when a paste becomes a file, how a file path in
a reply is read, how a line of thought is picked from a reasoning
block, how a search is ranked. Everything else transfers as a
design: we know exactly how it behaves and write it on Tend's rows,
tokens and kit.

## Where Tend is already ahead, and stays as it is

- **Context % and tokens per second under the box.** T3 Code shows
  context only in a side panel and has no rate anywhere. The
  rebuild has the line but it is empty today; finishing it is in
  the list below.
- **Picking a program, model and effort.** Ladders, "the program's
  own choice", each program asked for its models with a note when
  the ask failed, and one picker in three places. T3 Code has none
  of that. It has search and favourites, which are worth adding.
- **Stop.** Words, a grace period, and the words you had queued
  come back into the box.
- **Steer or queue is the daemon's choice**, from what the program
  can do. T3 Code makes you pick with a modifier key.
- **Comments.** Threads on a page that last, with replies, resolve
  and drawn marks. T3 Code's are one-shot quotes.
- **Asks.** Options with consequences, a lean, blocking or not,
  secrets and sign-ins, answered by letter.
- **Mail from another Tendy folded to one line.**

## Everything proposed

Take the code means a faithful port of a small file, with the
notice. Take the idea means Tend's own code, drawn with Tend's kit.

| What you get | From T3 Code | Size | What the daemon must add |
|---|---|---|---|
| Your message shows the moment you send it | The idea | Small | A send carries an id the row echoes |
| The open ask shown above the composer, same card and keys | The idea | Small | Nothing |
| A run of tool rows folds to "Read 4 files, ran 2 commands" | The idea | Small | Nothing |
| Search in the program and model picker | The idea | Small | Nothing |
| The view stops following only when you scroll, not when the reply grows | The idea | Small | Nothing |
| Copy a message; paste or type anywhere lands in the box | The idea | Small | Nothing |
| Context % and tokens per second under the box, amber at 80%, red at 90% | Ours, finished, plus their colours | Medium | The last usage and the model's context size reach the page |
| A divider after a compaction: "Context compacted 182k → 24k tokens" | The idea | Small to medium | A row written when a compaction ends |
| Time elapsed on the working row | The idea | Small | The turn's start time |
| Remove, edit or send now on each queued message | The idea | Medium | Withdraw one queued message; send one now |
| The send press says what it will do: send, steer, queue, compact and send | The idea | Small | The daemon says which it will be |
| One line of live thought above the work, opening to the whole | The code (13 lines) and the idea | Medium | Programs report reasoning |
| Tool rows open to their input, output, command and diff | The idea | Medium | Tool rows carry them |
| The reply streams as it is written | The idea | Large | The open reply's words pushed as they grow |
| "Compact and send" when the prompt cache has gone cold | The idea, for every program | Medium | Each program says if it can compact on request and how long its cache lives |
| Images and files: paste, drop, a strip in the box, chips on the sent message | The idea | Large | A send carries files; each program is handed them its own way |
| A long paste becomes a file (32 KiB and over); ⌘⇧V pastes as text | The code (30 lines) | Small, after files | Files |
| A file path in a reply opens the files viewer at its line | The code for reading the path, the idea for the link | Small to medium | The Tendy's folder reaches the page |
| ↑ recalls your earlier messages | The idea | Small | A read of what you said to this Tendy |
| `/` for commands and skills, `@` for files, as chips in the box | The idea, their ranking ported | Large | Each program's commands and skills; the files of the Tendy's folder |
| Quote a passage of a reply into the box, with a note | The idea | Medium | A send carries quotes |
| Find in a conversation | The idea | Medium | Nothing |
| Favourite or recent picks in the picker | The idea | Small to medium | A setting |

Left out on purpose: sending one message to several models at once,
naming a model inside the message, themes imported from another
editor, voice input, and their fonts and button styling. The first
two are T3 Code's own jobs; the rest is taste.

## Three places I would not copy it

- **The compaction offer is for Claude only in T3 Code.** In Tend
  each program says whether it can compact on request and how long
  its cache lives, and the daemon decides. The page never asks
  which program it is.
- **Quotes travel hidden inside the message text there**, as a long
  link. Tend's messages are typed, so a quote rides beside the
  words as its own data.
- **Their rich input is 2,000 lines wired to their own things.**
  When chips come, Tend adopts the same editor library (Tiptap) and
  writes its own few pieces, keeping their best idea: the draft
  stays plain text, and a chip is a token in it.

## The order I would build in

Each line is one slice, cheapest gain first.

1. **Page only.** Your message at once; the ask above the composer;
   folded tool rows; search in the picker; following; copy; paste
   or type to focus.
2. **Numbers the daemon already has.** The line under the box; the
   compaction divider; elapsed time.
3. **The queue.** Remove, edit, send now; the send press says what
   it will do.
4. **What the Tendy is doing.** The thought line; tool detail.
5. **Streaming.** The largest change in feel, and it also ends the
   page re-reading the last fifty rows every second while a Tendy
   works.
6. **Compact and send.**
7. **Files.** Then the long paste and file paths in replies.
8. **The rich input.** History, the `/` and `@` menus, quotes.

**What only a real program can show:** whether Pi reports a token
count before and after a compaction (without one the divider can
only say "Context compacted"), and whether each program reports its
model's context size, which the percentage needs.

**What I build on if you say nothing:** the table and the order
above, after the QA.

**Yours to settle:**

1. **Where a draft is kept.** Today a draft is lost when the page
   reloads. T3 Code keeps it in the browser. My lean: the daemon
   keeps one per Tendy, so it also follows you to the phone.
2. **A new dependency for the rich input.** Tiptap is about fifteen
   packages, MIT, and Tend has no equal. My lean: yes, but only
   when the `/` and `@` menus are built, and a plain box until
   then.
3. **Streaming is fifth by cost.** If the feel matters more to you
   than the order, it can go first; it stands on nothing before it.
4. **Anything in "left out on purpose" that you want.**

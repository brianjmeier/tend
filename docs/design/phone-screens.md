# Tend on a phone

The screens are in `phone-conversations-pages.html`: click through it, or open it on a phone. This note says why they are that way, which rule picks the arrangement, and in which order it is built.

## What was wrong

The phone draws the desktop made small: a chat card floating over a board you zoom. Four things follow from that.

- **The layout flips.** Every move of the finger sets the card's height, and at full height the page swaps to another form. Near that height each small move swaps it again.
- **Two texts share one place.** A question fills up to 68% of the conversation, scrolls on its own, and has the same background.
- **The board is tiny.** One wide drawing sets the zoom for the whole board, down to 25%, so every card shrinks with it.
- **Four rules decide what a phone is**, and they can disagree: the screen's size and touch (`screenOf`), the app being paired (`usePhoneApp`, asked in 18 places), the pane's measured size (`onPhone`, 9 places), and a mark on the page (`useWide`).

## The screens

A phone shows one screen, and each screen scrolls as one piece.

| Screen              | What is on it                                                           | How you get there                                               |
| ------------------- | ----------------------------------------------------------------------- | --------------------------------------------------------------- |
| **Garden**          | Its name and standing, what needs you, its cards, the gardens inside it | Tend opens on Home. Press a garden to go in                     |
| **Conversation**    | What was said, and the message field                                    | Press the message bar at the foot of any garden                 |
| **Question**        | One question, its answers and Send                                      | Press its line, in a garden, in a conversation or from an alert |
| **Find**            | Every garden, a search field, the Backyard, the archive, Settings       | The glass in the top bar                                        |
| **A drawing alone** | One wide drawing, to pinch and move                                     | Press the drawing on its card                                   |

Two movements, each with one meaning. Going deeper comes in from the side. A question rises from below. Back undoes the last one, by the system's gesture, the arrow, or a swipe down on a sheet. A sheet or screen follows the finger and settles once, when it lifts.

**On a phone a question lives on its own sheet, everywhere.** On an iPad the same sheet stands in the middle, and a computer's window answers as it does today. The conversation shows it as one line above the message field, and that line opens the sheet. The answer is then kept in the conversation. The message field only ever sends messages, so "Answer, or steer…" goes away. After an answer the next question comes up, until none is left or you close it.

**A board is a column.** Its head stays on top with the way out, then how the work stands, in full. Cards take the full width, one under another, in reading order, with no zoom. A question on it is one short line that opens the question. A kanban's columns stack, and a long one shows its first five rows. A table's row is its first words, with the rest under them. A graph, a diagram or a page of words wider than the screen is shown whole on its card and opens alone, to pinch and move.

**The top bar never grows.** It holds a name and one or two words. The full standing is on the garden's screen, and with the model, context and allowance on the sheet behind the name.

**Tendy stands in the bottom right corner**, at the right end of a garden's message bar. It lands there when Tend opens. The bar has its own ground, so Tendy covers no card. Pressing the bar opens the conversation, where Tendy is in the top bar and that corner holds Send.

## What red means

Red means something failed: a save, a start, a line to a computer. It colors one word, never a block.

What waits for you is not a failure. Today `--color-waits` paints it, and on a dark screen that reads as red, in filled blocks. **Chosen: amber**, on the mark, the count and the dot, with no filled block. Green nearly disappears on Tendy's leaf and looks like every other press and link.

Three uses of that color don't mean waiting. A failed hold turns red. "Changed" in a diagram and in code needs a color of its own.

## Where the internal words come from

- "Stalled · owes garden.leaveResult to …" is `workWords` in `packages/protocol/src/work-words.ts`. One sentence serves both the agents that read `garden.peers` and the person reading a card.
- "Stopped with this owed: … Why: it went idle again after its reminder" is `stalledWords` in `packages/view/src/calls.ts`, with the reason from `IDLE_AGAIN` in `apps/daemon/src/finishing/index.ts`.

They are wrong on the desktop too, so they are fixed there. Agents keep their sentence. A person reads "Stopped early". When another Tendy has already been told, that is all. When nobody else can act, it becomes a plain question: "Trail Photos stopped before it finished. Should it go on?"

## The one rule

> A touch screen up to 720 points wide, or up to 500 on its short side, shows one screen at a time. Everything else shows the board with the conversation beside it.

`screenOf` in `apps/app/src/screen/screen.ts` already measures exactly this. It becomes the only place that decides, and every part is handed the answer: `one` or `beside`.

- An iPad on its own is `beside`, with a finger's sizes. Half an iPad is `one`, and widening it goes back to the same garden and conversation.
- A computer's window is always `beside`, however narrow.
- `usePairedApp` says what a paired app may do. It never decides how anything looks.
- Every part reads the answer from `apps/app/src/screen/on-screen.ts`. Whether a pane is too narrow for something beside it is another question, `noRoomBeside`, and a computer has it too.

## Shared with the desktop

Data, the cards and their parts, the conversation's rows, the composer, answering with its kept drafts, clearing, skipping, the history behind Back. The question sheet exists already (`asks/answer-sheet.tsx`), but only Home's list opens it. Only the arrangement around these is new.

## What goes away on a phone

The floating chat card with its grow, shrink and fold presses and its drag, the zoom bar, the sidebar's sheet, the forward arrow, the question chip and the question card inside the conversation.

## Where Tend opens

The person tried four starting points and liked two: Conversations, and One page each. `phone-conversations-pages.html` combines them, to click through or to open on a phone. Choosing a version there opens the same conversation in it.

- **Tend opens on a list:** what needs you, then the conversations with their last words, latest first.
- **The list folds into the faces.** Pressing a conversation flies each face to its place in a row at the top, in the same order. Back unfolds it. The order stays frozen until then.
- **One page each.** A face or a sideways swipe goes to the next Tendy, and the message field keeps its focus.
- **Your place is kept**, on every page and on every board. New words get a mark and a button, and never move the page unless you are at its end.
- **You see who you write to.** The field says "To Harbour Walk" while you type. Every Tendy keeps its own draft, and the list shows it.
- **An amber count** is that Tendy's own open questions. A green dot means it said something new.

**Chosen: the board sits behind one line** at the top of the conversation. Tapping the line opens the board over it. `board-two-ways.png` shows both ways that were tried.

|                                                 | Board behind one line             | Board above the words |
| ----------------------------------------------- | --------------------------------- | --------------------- |
| Answer two questions in a row                   | 5 presses                         | 5                     |
| Tell three Tendies one short thing each         | 6                                 | 6                     |
| Find out which sections still have to be walked | 2                                 | 1, and a scroll       |
| Read a long reply to its end, and steer         | 3                                 | 3                     |
| Share a picture into a conversation             | 4                                 | 4                     |
| **All five**                                    | 20 presses, 16 screens, 2 scrolls | 19, 15, 3             |

The line won because it is the Tendy's own standing, which Tend already keeps, so a page says how the work stands without opening anything. The board opens over the conversation and leaves your place alone. With the board above the words, how far away it is depends on how much was drawn and said.

Two second readers reviewed it from pictures: GPT-6 Astra twice, then GPT-6.3 Astra through Claude Code, which was told neither what the other had said nor what I prefer. Both pick the line, and both say a row of 20 faces does not work. Their reviews are in `astra-on-phone-pages.md`. What came of them:

- The board behind a line in place of a shelf of cards. The line may take two lines of text.
- The name in the field, the stronger chosen face, and a pencil on a Tendy with an unsent message.
- The kept place and the "New" mark.
- "Answer" on the question's line. Words already typed go along into the answer, so a message is never mistaken for one.
- Five faces at most: the one you are on and the latest others. Swiping stays inside those five, and an older conversation joins them when you open it.

One point is not taken: removing Home's message bar from the list. Tendy stands in that corner when Tend opens.

With the keyboard up, the faces become a slim row of names and the board's line steps aside. Before, about four lines of the conversation were left.

**Built so far.** The list, the pages, the faces, the swipe, the board's line, every question on its sheet, on a phone and an iPad, and the board as a column. Four things differ from the prototype for now:

- The list keeps the press for the sheet of gardens beside the wordmark. Settings, the archive and the Backyard are in it until Find replaces it.
- The message field keeps its own presses: a file, the microphone and the program. Tendy stands at the end of the list's message bar, not of a page's.
- A finished column is not folded. Nothing a toolkit sends says that a group is finished, and a row that is well may still be at work (`PHONE-4`).
- The list does not fly into the faces yet, and new words get no line of their own in the talk.

**Not settled:**

- Whether people use the faces at all, or go back to the list each time. GPT-6.3 Astra would drop the row if three of five people did.
- A script counted the presses, without a keyboard on the screen. It has not been tried on a real phone.

## Slices

Each is its own pull request, tests first, with pictures of the desktop before and after.

|     | Slice                                                                                                                                                                | Closes                                    |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| 1   | A drag keeps the form it began with and settles when the finger lifts. Narrow desktop panes have the same fault, so this stays useful after the phone loses the drag | `7279b23e` flipping                       |
| 2   | One rule decides the arrangement. On a phone the conversation is its own screen, with a one-line top bar and the message bar at the foot of a garden                 | `06d29939` seven-line bar                 |
| 3   | On a phone and an iPad every question opens on the sheet, and the conversation keeps one line for it                                                                 | `aa3325d4` question over the conversation |
| 4   | Words for a person apart from words for agents, and red for trouble only, on every screen                                                                            | part of `837da395`                        |
| 5   | A board is a column on a phone, with what needs you first and wide drawings opening alone                                                                            | `837da395` board at 36%                   |
| 6   | Find, the movements between screens, and swiping back from the edge                                                                                                  | `00c5163a` the whole experience           |

Slice 4 touches none of the others and can go at any time.

## Not known yet

- **Swiping back on an iPhone.** Nothing in the native shell turns it on. The page can follow the finger itself, as the prototype does, or the shell can switch on the system's. To be tried on a simulator in slice 6. Android's own gesture already walks the page's history.
- **A page with scripts of its own that is wider than a phone** still scrolls sideways on its card. Shrunk, its presses would be too small, and a finger on it belongs to the page, not to pinching.

## Looked at elsewhere

- Apple's [guidance on sheets](https://developer.apple.com/design/human-interface-guidelines/sheets) wants a way out beside the button that finishes, and care with unsent edits. Drafts here are kept when a sheet closes.
- Android's [window sizes](https://developer.android.com/develop/adaptive-apps/guides/get-started-with-adaptive-apps) go by the room the app has, not the device. Half an iPad follows the same idea.
- Slack's [interactive messages](https://docs.slack.dev/messaging/creating-interactive-messages/) open a separate view for anything longer than a press. Its [request tutorial](https://docs.slack.dev/tools/deno-slack-sdk/tutorials/mobile-request/) then replaces the buttons with a line saying what was decided. The answered line here does the same.

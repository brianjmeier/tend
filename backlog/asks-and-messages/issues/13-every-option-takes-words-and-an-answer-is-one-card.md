ID: ASK-13
Status: needs-triage
Type: feature
Created: 2026-12-04
Project: asks-and-messages
Spec: [Asks and messages](../spec.md)

# Every option takes words, and an answer shows as one card, not message rows

**Why**: Brian, 4 Dec: "on the questions component, the field to fill in text should be mandatory per option, I should never have to answer around the options. That text and all answers should be sent as something close to a comment (in the way it looks in the chat) not as messages that even history captures. All answers/questions together."

**What**:
- Every option of every question has its own words field. Words stay optional to type; the field is always there.
- Sending answers the whole card at once, as today.
- In the conversation the answer shows as one card, like a comment: each question, the pick and the words under it. No message row for each answer.
- The Tendy still reads the answer, and words still count as the person's word for Safety (BNC-05).

**How**: Subtract: `words: "none" | "shown"` (`toolkits/messages/index.ts:63-117`) goes, and words hang on the option, not on the question. The daemon's letter (`apps/daemon/src/asks/index.ts:238`, `answerBody`) carries words per option. The transcript row `PickedWords` (`apps/app/src/transcript/rows.tsx:623`) becomes the one answer card. Lean (decided, says so here): the Tendy receives the answer as before, since it has to see it to act; only the look in the conversation changes.

**How it is proved**: A three-question ask answered with words on two options shows as one card in the conversation; the Tendy's letter has each option's words; Safety's review cites them.

## Comments

2026-12-04, Builder, leans taken:
- Only a Tendy's questions (raised through `messages.ask`, or by a toolkit through `raise`) take words under each option (`ownWords: "each option"`). A program's own asks (Claude Code, Codex, Pi) keep their program's reply shape, since the program has no place for words per option.
- `messages.ask` takes no `words` input any more, and a question needs at least one option: the person always picks and writes under the pick, never answers around the options.
- A pick sent the older way (one label, no words), as an older app or phone does, is still taken, as that pick with no words. (Withdrawn after review, see below.)
- A Tendy's ask still open from before is read as taking words under each option. (Narrowed after review, see below.)
- The letter about an answer draws no row of its own in the conversation; the one answer card is the row.
- A one-question ask still sends on the pick, carrying whatever was typed under that option; Enter in an option's field sends it, and typing under an option picks it.
- Words reach the Tendy indented under the question they answer (`In their words: …`), and Safety reads them as words the person wrote under the option they picked, which an allow may quote.

2026-12-04, Fixer, after review:
- A pick carries its words on the one `picked` reply (`labels` and `words`); there is no second `chosen` reply. The app and phone ship with every install, so the wire takes only the new shape; only answers kept on disk before this read an old pick as one with no words.
- A Tendy's ask still open from before that has a question with no options (one asked in words alone) cannot be answered under the new card, so Tend closes it when it starts, and the Tendy gets a letter saying to ask again with options. Asks with options carry on as taking words under each option.
- A program's question refuses words written under an option, since the program has no place for them.
- The answer card in the conversation reads as a comment: the comment glyph, "You answered" as its heading, then per question the question muted, the pick in ink, and the words in prose set in under the pick. "You picked:" is gone; the heading says it.
- The words field under an option is a textarea that rests at one row and grows with what is written; Enter sends, Shift+Enter writes a new line. In the Decision grid the option card fills its row, so both fields line up.

2026-12-04, Fixer, second review:
- A program's question takes words under each option too, wherever the program takes words of the person's own: a single-choice question from Claude Code, Codex (with its own-answer option) or Pi (with its custom-response option). A pick with words goes to the program as one words reply, the option then the words (`Nightly: after the backup ends`). This replaces the two leans above that kept program questions out. A question that takes its options alone (an Allow or Deny, a Pi confirm, a form's picker) has no place for words, so it shows no field and refuses words under an option in the program's own words. A question of several picks keeps its one words field, since words hang on one pick.
- On a one-question ask that sends on the pick, an option with words typed under it shows a send glyph in its pill; the others show circles. The check is gone from pills nothing has picked.
- "You answered" is the card's heading, in ink and medium weight like the other folded rows' verbs; the questions stay muted under it, and the gap between answers is wider than the gaps inside one.

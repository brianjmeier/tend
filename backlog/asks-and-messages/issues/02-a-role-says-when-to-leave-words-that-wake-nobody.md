ID: ASK-02
Status: needs-triage
Status was: todo
Type: improvement
Created: 2026-12-02
Project: asks-and-messages
Spec: [Asks and messages](../spec.md)

# A role says when to leave words that wake nobody

**Why**: 2 Dec, his words: "any mention or skill for fyi on prompts like agents.md?" There is none. Builders, Fixers and Gardeners hold `messages.fyi`, and the tool's own words are all that teach it; no role text says when words that wake nobody are the better choice than a letter, and a letter wakes a Tendy and costs a turn.

**What**: One sentence in the text of each role that holds the tool: what is worth knowing but needs no act now goes by fyi, and a letter is for what must be acted on.

**How**: In the role texts, not a skill (his rule: a tool that documents itself before a skill). First read on the devbox whether Tendies use fyi today; if they do, this may need nothing.

**How it is proved**: A trial on a weak model, six runs with and six without the sentence, on a task where one thing to tell needs no act and one does.

- 2 Dec, 21:20 (FD-R491): filed, not built.

ID: AFTER-202
Status: needs-triage
Status was: todo
Type: improvement
Created: 2026-12-02
Project: upkeep
Spec: [After the first install](../spec.md)

# The review bot's rule resolves at once from the bot's own status, and sweeps its records

**Why**

The rule that landed with AFTER-192 never reads a comment's words to
make a post due, so a bot that says it is rate limited is told to
resolve only after three asks with no review, about 45 minutes. The
owner, 2 Dec: "We can go with this and improve later". Its whole-rule
review also left two small things.

**What**

- Resolve at once when the bot's own status on the head commit says it
  could not review, read from GitHub's status for that commit, never
  from a comment's words.
- The "bot is at work" stop reads the bot's last comment from any head,
  not only the current one.
- The records under `bot-asks:` and main's old `detail:` cache entries
  are swept when their pull request is merged or closed.
- A pull request with no checks at all is never asked today (its checks
  read as unknown): decide whether "no checks configured" can be told
  from "not listed yet" and asked.

**How**

In `toolkits/pr` and `toolkits/github`, each test first, judged against
the lane's one rule: a comment's words or time can stop a post and never
make one due.

**How it is proved**

The lane's contract test still holds (any comment stream's posts are a
subset of the posts with none), with a case for each point above.
Against real GitHub: which form of the bot's login the author filter
takes, and whether a clean pass leaves a review on the commit.

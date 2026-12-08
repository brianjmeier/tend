ID: MEM-08
Status: in-review
Type: feature
Created: 2026-12-04
Project: Garden memory
Spec: [Garden memory](../spec.md)

# The Lookout, and a reader that checks each finding before it posts

**Why**: his ruling on MEM-02: "a reviewer started on its garden that should have a better name than 'watcher'. We should also use a reader and a reviewer agent in tandem so we don't overwhelm the watcher with false positives and creates useless turns. Everything than can be just code and deterministic, should be."

**What**: the [tandem verdict](../tandem-verdict.md): the watcher is the Lookout; `review.post` refuses a finding that cites no changed line; any other draft with findings is kept, and a reader beside the Reviewer judges each one against the lines it cites; only kept findings post.

**How it is proved**: tests under `tests/own/toolkits/reviewers` for each row of the verdict.

## Comments

Built on `claude/garden-memory`, row by row of the verdict:

- T6: the watcher and "the head" meaning that Tendy are the Lookout in code, words, comments and the README; the toolkit id, setting ids and store keys stay.
- T2: `tests/own/toolkits/reviewers/findings.ts` reads the first line of `review.post`'s words as the opening (the commit, and with approve what was checked) and each line after it as one finding; a finding names `path:line` of a changed path, inside a hunk of `pr.diff`. A wrong one, and an ask for changes with none, is refused in the call. `review`'s own `post.says` (not this set-up's to change) already asks for this shape; the refusal says it again.
- T3: a review with findings is kept under the new key `draft <record>`; the owner's `startHanded` in the `review.post` fill starts `reader` with the part `checker`, once per head and round (`checker of <link> at <head> after <round> reviews there`). The checker's skill is `CHECK_A_FINDING` in `judgment.ts`.
- T4: the Reviewer's part listener `checked` (every 30 s) posts the kept findings through the same checks, holds and Auto Review, so the memory is kept in the Reviewer's hand and holds only what was posted; all dropped on an ask for changes mails the Reviewer once.
- T5: ended, refused (`held`), stopped, idle after a turn, or 15 minutes unjudged holds the draft for the person: "Held for you" on the desk, "Review held for you" with "Post it" (`reviewers.postHeld`, person alone) on the Reviewer's board, the author told once.
- Decided here: findings posted again at a head whose reader already ended are held for the person, since the reader starts once per head and round; an ask for changes with no finding is refused.
- Seen: two parts whose tools differ lose the typed inputs of their tools (`defineToolkit`'s `Ps` inference), so `reviewers.hold` reads its input itself (`holdIn`); `tests/own/toolkits/review-loop` works around the same.
- 2026-12-07: rebuilt without parts by slice 8 of [Remove handing](../../own-toolkits/remove-handing.md). The Lookout starts its own `lookout-reviewer` through `pr.startReviewer`; it posts and holds with `reviewers.post` and `reviewers.hold`, which run every check above and then call `pr.review` as the Reviewer. A `draft-checker` it starts under itself, telling nobody, judges each finding with `reviewers.unread` and `reviewers.judge`, and the Reviewer's `checked` listener posts the result and ends the checker. `review.post` and `startHanded` are gone from it, and no patch is handed to the Reviewer: it reads the diff itself with `pr.diff`.

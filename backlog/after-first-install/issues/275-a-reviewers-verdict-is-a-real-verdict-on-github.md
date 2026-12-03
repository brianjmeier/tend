ID: AFTER-275
Status: done
Landed: 70eaed25a9
Type: bug
Created: 2026-12-03
Project: upkeep
Spec: [After the first install](../spec.md)

# A Reviewer's verdict is a real verdict on GitHub

**Why**: A Reviewer started with `pr.startReviewer` told him it had approved and that Tend had put it on GitHub as a comment, so it did not count there. That was a decision of 23 November (row L1): Tend holds one GitHub sign-in, his, so the verdict was only said in a comment. On 3 December he ruled: "that's a bug, a misunderstanding, any reviewer should be able to approve or request chagnes".

**What**: `review.post` from such a Reviewer posts approve as an approval and ask for changes as a request for changes, pinned to the head it read. On a pull request the signed-in account opened, GitHub takes neither: there it stays a comment that says the verdict, and the tool's answer says why, so the Reviewer does not report it as a fault of Tend's.

**How**: `postOf` in `toolkits/pr/reviewing.ts`. Whose pull request it is, is read (the author against the signed-in login, `sameLogin`), not found by trying and catching GitHub's refusal. When the login cannot be read the verdict is posted and GitHub decides. Nothing else changed: not `pr.review`, not his Reviewers toolkit and its hold, not the review loop.

**How it is proved**: `toolkits/pr/reviewing.test.ts`: on another account's pull request each verdict posts its own event at the head read; on the signed-in account's own, both post a comment and the answer says why; a moved head posts nothing.

- 3 Dec, 16:42 (FD-R543): on main as 70eaed25a9, read by an independent reviewer first. What it leaves open is in AFTER-277, one item of it his to rule.

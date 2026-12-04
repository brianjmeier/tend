ID: MEM-02
Status: done
Type: question
Created: 2026-12-04
Project: Garden memory
Spec: [Garden memory](../spec.md)

# Does the guardian's own conversation review

**Why**: he asked for "the best guardian to review that PR". What was built hands the review to the guardian's garden: a Reviewer starts inside it, so no working Tendy is woken and posting stays gated (`pr.review` refuses a call not handed by a part, toolkits/pr/reviewing.ts:133). The guardian's own conversation, which knows the code, does not review.

**The question**: should the guardian itself review, woken by Tend's letter, even mid-build? That needs a way for the guardian to post through the gated part (it cannot be handed one from the watcher: a part is handed only one level below) and an answer for a busy guardian.

**Lean**: no; the guardian's knowledge reaches its Reviewer through memory, which puts the guardian's garden one step away.

## Comments

**4 Dec, his ruling**: "a reviewer started on its garden", as built. With it: the garden that watches gets a better name than "watcher", and a reader and a reviewer work in tandem so false positives and useless turns do not reach it, with everything code can decide decided by code. That work is MEM-08.

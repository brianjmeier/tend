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

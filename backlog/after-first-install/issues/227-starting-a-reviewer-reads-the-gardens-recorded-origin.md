ID: AFTER-227
Status: needs-triage
Status was: todo
Type: bug
Created: 2026-12-02
Project: upkeep
Spec: [After the first install](../spec.md)

# Starting a Reviewer reads the garden's recorded origin

**Why**

Left by AFTER-217's independent re-read (its S3) on 2 Dec: the path
that starts a Reviewer still works out the garden's GitHub repository by
searching upward from the garden's folder and keeps a user in the
address. A garden whose repository is a plain folder inside someone
else's checkout could have a Reviewer started on the outer repository's
pull requests. Since 2 Dec every Gardener holds that tool.

**What**

`pr.startReviewer` accepts only pull requests of the repository the
garden's clone is recorded against; nothing searches upward.

**How**

The builder's smaller way: the daemon answers the garden's recorded
origin (through `here()` or the repositories answer) and the pr
toolkit's own lookup goes. That changes an answer's shape in the SDK and
adds no name.

**How it is proved**

The re-read's bench as a test: a plain folder inside a checkout starts
no Reviewer for the outer repository.

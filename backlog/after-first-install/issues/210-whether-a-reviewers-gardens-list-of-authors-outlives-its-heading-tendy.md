ID: AFTER-210
Status: needs-triage
Status was: todo
Type: decision
Created: 2026-12-02
Project: upkeep
Spec: [After the first install](../spec.md)

# Whether a Reviewers garden's list of authors outlives its heading Tendy

**Why**

The list of authors who get the closer look is kept under the Tendy that
heads the garden. When that Tendy ends, the toolkit's `ended` hook
removes everything kept under it, the list with it: the next head starts
with an empty list, and approvals the person meant to hold post by
themselves. Found 2 Dec while closing AFTER-205. Not ruled anywhere.

**What**

The owner's answer to one question: does the list belong to the garden
(lean: yes, it is the person's setting for that garden, and survives its
head) or to the Tendy that heads it?

**How**

If the garden: keep the list under the garden, and move a list found
under a head when the toolkit next starts.

**How it is proved**

A head ends and a new one starts: the same author's approval is still
held.

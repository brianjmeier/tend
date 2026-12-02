ID: AFTER-205
Status: done
Type: bug
Created: 2026-12-02
Project: upkeep
Spec: [After the first install](../spec.md)

# Only the person takes an author off the Reviewers' list

**Why**

The Reviewers toolkit holds an approval for the person's press when the
pull request's author is on the person's list. An automated security
read on 2 Dec found that `removeAuthor` let the Tendy that heads the
garden take an author off, after which the approval the list was there
to hold posted by itself. The owner's ruling of 30 Nov: the list of
authors stays and is enforced by code.

**What**

- Adding an author makes the hold stricter: the person and the heading
  Tendy add, as before.
- Taking an author off loosens it: only the person does, by the press
  the toolkit drew. A Tendy's call is refused in words that name that
  press and say the Tendy may ask.
- The tool's own words say who may do what, so a Tendy does not learn
  it by refusal.
- The owner's own copy of the toolkit takes the same change.

**How**

`tests/own/toolkits/reviewers/index.ts`, `listChanged`: a caller that is
not the person is refused before the list is read when the change takes
an author off. Every other tool of the toolkit was read for the same
shape; none loosens what code holds.

**How it is proved**

Through the toolkit as a Tendy and as a press call it: the head's remove
is refused and the list is unchanged; the same author's approval is
still held afterwards; the person's press removes; the head's add still
adds.

- 2 Dec, 07:55: on main at e3b8e01d61.

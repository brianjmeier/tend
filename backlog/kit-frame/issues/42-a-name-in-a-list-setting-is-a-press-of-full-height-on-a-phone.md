ID: FRAME-42
Status: needs-triage
Status was: todo
Type: bug
Created: 2026-12-02
Project: kit-frame
Spec: [The app drawn from the kit](../spec.md)

# A name in a list setting is a press of full height on a phone

**Why**

Seen on 2 Dec in the pictures of the reviewers list (PULL-11): at 390
wide with touch, each name in a list setting is an edit press 19 px
tall. The house rule is 40 px for a press on touch. It is the list
control's own drawing, so every list setting has it, not only the new
one.

**What**

On touch, the name's press in the house list control is at least 40 px
tall, in every list setting. Nothing changes for a pointer.

**How**

In the list control, once; no setting changes.

**How it is proved**

The visual harness at 390 with touch measures every press in one list
setting at 40 px or more, and the 1440 pictures are unchanged.

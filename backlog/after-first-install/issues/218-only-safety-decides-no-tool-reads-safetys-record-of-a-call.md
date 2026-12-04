ID: AFTER-218
Status: done
Landed: 9e20cd08a8
Type: bug
Created: 2026-12-02
Project: upkeep
Spec: [After the first install](../spec.md)

# Only Safety decides: no tool reads Safety's record of a call

**Why**

The owner, 2 Dec, with Safety off, after a review request was refused
twice although he had answered its ask in typed words: "this is so
frustating...safety is off", then: "safety is there for a reaosn no
other tool should decide on permisinos ever. Look for other instances of
the "reading on safety's records" pattern and exterminate it. Banned!"

A tool looked for the person's words in the record Safety's reviewer
attaches to a call (`tend.checked()`). With Safety off nothing attaches
any, so the tool enforced Safety's rule alone and its refusal led into
an ask whose answer could never pass. The read is in two functions of
the pull request toolkit, `sourceOf` and `onPersonsWords`, used for the
review request, merge and close by a Tendy that is not the holder, a
review posted on GitHub, and setting or lifting a gate.

**What**

- The read is deleted and taken off what a tool is handed, so a toolkit
  that tries does not compile.
- `pr.requestReview` decides nothing about who may ask whom. Safety's
  rule alone allows the person's listed names and sends anything else to
  its reviewer. With Safety off the request goes through.
- Merge and close: the holder or the person's press. A posted review:
  the Tendy handed it or the person's press. Gates: the person's press.
- No refusal tells a Tendy to ask the person for words unless that
  answer really gets the call through.
- For the owner, unchanged: one table of every other place where a tool
  refuses a Tendy because it is not the person or not the holder.

**How**

Stacked on the reviewers list's second slice (AFTER-214), in the same
files. An independent reader reads it before it lands, because it
changes who can cause a write to a pull request.

**How it is proved**

Through the toolkits' fakes and the composed safety-rules supervisor:
with Safety off a Tendy's request for a name outside the list reaches
the fake GitHub, held or not; with Safety on a listed name is allowed by
rule, another goes to the reviewer, and an allowed call is sent without
the tool looking at why; a Tendy that is not the holder does not merge
or close and its refusal names `pr.take`; no file under `toolkits/` or
`roles/` outside Safety's own names the read.

- 2 Dec, 10:35: ruled, swept and filed (FD-R421). Brief kept beside the
  worktrees, `safety-alone-BUILD.md`.
- 2 Dec, 11:05 (FD-R426): built on its branch and with the independent reader. The owner on the table of refusals for not being the person or not the holder: "I agree to keep all of those cases". They stay in the tools, unchanged.
- 2 Dec, 11:20 (FD-R428): the independent read passed it (no must-fix). Widened by the owner's ruling on the list of reviewers: the list and Safety's rule that read it go in this lane; a review request is allowed by rule and the tool only checks its input.
- 2 Dec, 12:31 (FD-R433): on main through 9e20cd08a8 after an independent re-read with nothing that must be fixed. No tool reads Safety's record of a call; `tend.refused()` answers only a toolkit that declares `supervises`. Left for AFTER-225: `tend.calls()`, the unused cite-the-words check, a "Lift gate" press.
- 4 Dec: closed as landed. Brian, 4 Dec: "Close those 51." Evidence: 9e20cd08a8; its leftovers are in AFTER-225, joined into AFTER-153.

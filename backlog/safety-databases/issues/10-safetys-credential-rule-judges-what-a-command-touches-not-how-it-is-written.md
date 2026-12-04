ID: SAFE-10
Status: needs-triage
Status was: todo
Type: improvement
Created: 2026-12-02
Project: safety-databases
Spec: [Safety and Databases: what the old app had and the new lacks](../gaps.md)

# Safety's credential rule judges what a command touches, not how it is written

**Why**

The hard rule that keeps a Tendy out of the folders holding credentials
and secrets judges the text of a shell command. On 2 Dec one review
round of the lane for an MCP server's own client (AFTER-197) found four
ways round it, all of the same kind: a glob whose folder is the secrets
folder, braces, `**`, and a glob over the folder's parent. Each got its
test and its fix. Four of one kind in one round says the shape is wrong:
the next spelling will get through too.

**What**

The rule refuses by what a command would open, whatever the spelling.
One place decides, and a new spelling of a path needs no new case.

**How**

Options to weigh before building, with a read-only advisor as the step
back rule asks: resolve every word of the command against the file
system before judging; refuse any command whose words could expand
inside the data folder at all; or move the secrets out of reach of a
Tendy's shell, so the rule guards nothing a shell can open.

**How it is proved**

The four spellings of 2 Dec stay refused, and a table of spellings
written by someone who has not read the rule's code is refused whole.

- 2 Dec, 07:58: a second independent read of the same lane found more
  of the same kind, with ordinary commands: a walk of a parent folder
  (`find`, `grep -r`, `tar`, `cp -r` over the folder that holds Tend's
  data) and a symlink made first and read afterwards all get past the
  rule. With Safety off nothing is refused at all. Not patched case by
  case: they are this ticket.

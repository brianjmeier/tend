ID: ONCALL-1
Status: backlog
Landed:
Type: bug
Created: 2026-12-28
Project: on-call
Reports: 75a67b847109d3f167c86188ff0ab3f4a7fc0617f5a8028c8bc309bba8718c28

# On-call reads a real open incident

**Why**: On-call refused the first real open incident of Better Stack,
because one field was not the yes or no it expected. With no incident open,
the same setup had passed its check, so the fault showed only when On-call
was needed.

**What**:

- An incident is read when it holds what On-call needs. A field that is
  missing or empty there is taken as unknown, never as a failure.
- One incident that cannot be read does not hide the others.

**How to verify**:

- Read an answer in the form Better Stack documents, and one with each
  optional field missing or empty.
- With one unreadable incident among three, the other two are looked at and
  the person is told about the third.

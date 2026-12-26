ID: PULL-10
Status: in-review
Landed:
Type: bug
Created: 2026-12-25
Project: pull-requests
Reports: 0544c5f8e99334d4a901759e22b10d3338f4cb4f8c1555a7f0084cc945283303

# A draft made by hand stays a draft

**Why**: Tend had made a pull request a draft for a hold, and it was marked
ready once the hold ended. When somebody made it a draft again by hand, Tend
marked it ready a minute later and told nobody.

**What**:

- Tend readies only the draft it made itself. Any ready, whoever pressed it,
  ends its claim on that draft.
- GitHub logs each draft and each ready, so Tend knows its own draft by where
  it stands in that log. Where the log cannot tell, the draft is not Tend's.
- Tend, a Tendy and the person may share one GitHub login, so Tend keeps who
  called each draft made through it. The person's press makes any draft theirs.
- Build and land asks the person about a draft made by hand at every approved
  head, and marks it ready at none. A draft a Tendy made while it worked is
  marked ready as before.

**How to verify**:

- Tend's draft is readied, then somebody makes it a draft: it stays one, and
  its card says who can end it.

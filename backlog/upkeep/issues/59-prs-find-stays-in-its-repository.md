# UPK-59 — actions.prs.find can no longer be steered to other repositories through search qualifiers

ID: UPK-59
Status: done
Type: bug
Created: 2026-10-23
Project: upkeep

## Why

R-117 (report 40): `find` joined the caller's `text`, `author`, `head` and
`base` raw into a GitHub search query
(`examples/stations/brian/stations/prs/reads.ts`). `{text: "repo:anthropics/claude-code fix"}`
answered #82987 from anthropics/claude-code, labelled as the station's own
repository, so any session could read other repositories through the station.
The rows were never checked against the repository asked for. (The report's
first claim, that author and limit were ignored, was a call without `--input`;
they work.)

## What

- `text` holding a search qualifier (a token matching `-?word:`) is refused:
  "text is plain words; use the author, state, head, base or commit inputs
  instead of qualifiers".
- `author` must be a GitHub login or "me"; `head` and `base` must be branch
  names with no whitespace, quotes or colons. Anything else is refused,
  naming the input, before GitHub is asked.
- Branch values are always quoted in the query.
- The Row fragment reads `repository { nameWithOwner }`; a row from any other
  repository is dropped, and total counts only the station's own.
- `find` is the only read that builds a search query.

## Comments

- Landed in the commit that adds this ticket.

ID: PULL-12
Status: backlog
Landed:
Type: bug
Created: 2026-12-25
Project: pull-requests

# One act on GitHub keeps to one login from its first read to its last write

**Why**: `pr.merge` asks for a GitHub client twice
(`toolkits/pr/landing.ts`). When the machine's login is switched between the
two, it judges as the old login and merges as the new one. A few writes in
`toolkits/pr/writes.ts` look the same.

**What**:

- An act takes its client once and hands it on to whatever it reads and
  writes.

**How to verify**:

- The login changes between the read and the merge: the merge goes out as
  the login that read, or is refused.

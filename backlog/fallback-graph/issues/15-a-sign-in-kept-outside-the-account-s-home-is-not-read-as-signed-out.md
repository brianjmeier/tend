ID: FG-15
Status: needs-triage
Type: bug
Created: 2026-12-04
Project: fallback-graph
Spec: [Fallbacks are two kinds of map](../spec.md)

# A sign-in kept outside the account's home is not read as signed out

**Why**: Before a move Tend reads the account's home for a sign-in file. A program that keeps its sign-in elsewhere (a keyring, or a place outside the home with no account entry in its config) is read as signed out, marked, and taken out of every map until a new sign-in; if the sign-in lands outside the home again, the next move marks it again. Read in the code only.

**What**: An account whose program is signed in is never marked signed out by the check.

**How**: Each program says where its sign-in can be read from, or says that it cannot be read, in which case the check does not refuse.

**How it is proved**: A program that keeps its sign-in outside the home: a move onto it launches and nothing is marked.

- 4 Dec, 04:16 (FD-R564): filed from the second review of AFTER-289. Not begun.
- 4 Dec, 09:53 (FD-R565): his ruling asked again on his return; still needs-triage.

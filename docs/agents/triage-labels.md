# Triage Labels

A ticket's state is its `Status:` line, one of seven words. The first five
are the skills' canonical triage roles, kept as-is; `in-review` and `done`
are this repository's own.

| Label in mattpocock/skills | Label in our tracker | Meaning                                                   |
| -------------------------- | -------------------- | --------------------------------------------------------- |
| `needs-triage`             | `needs-triage`       | Maintainer needs to evaluate this issue                   |
| `needs-info`               | `needs-info`         | Waiting on reporter for more information                  |
| `ready-for-agent`          | `ready-for-agent`    | Fully specified, ready for an AFK agent                   |
| `ready-for-human`          | `ready-for-human`    | Requires human implementation                             |
| —                          | `in-review`          | Built and handed in; a reviewer is on it                  |
| —                          | `done`               | On main; the ticket carries a `Landed: <commit>` line     |
| `wontfix`                  | `wontfix`            | Will not be actioned                                      |

When a skill mentions a role (e.g. "apply the AFK-ready triage label"), use
the corresponding label string from this table.

An `in-review` ticket never stays without a Tendy on it. Closing a ticket is
in `landing.md`.

Write only the seven, with nothing after the word. With any other status
the ticket's row on the board says its status cannot be read. Words that once followed the
status, or an older spelling (`todo`, `doing`, `in-progress`), are kept on
a `Status was:` line directly under `Status:`.

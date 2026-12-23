ID: COMP-10
Status: backlog
Type: task
Created: 2026-12-23
Project: companion

# A person can allow an app that has no developer's signature

**Why**: An app is known by its identifier and its developer's team, both read
from its signature (`packages/tend/src/allowed-apps.ts`). An app somebody built
themselves, or one signed without a developer, has no team. Any other program
could carry the same identifier, so such an app cannot be allowed today, for
computer use or for Home's overlay.

**What**:

- Decide what such an app is known by. The hash of its code names it exactly, and
  every new build of it asks again.
- Say on the card that nobody stands behind the app.
- Keep it on the one list, with the one card and the one check.

**When to take it up**: when a person wants a Tendy to use an app they build
themselves, or asks why no card comes for one.

**How to verify**: allow an app signed without a developer, and look at it. Build
it again, and the next look asks once more. A second app with the same identifier
is never seen on the first one's yes.

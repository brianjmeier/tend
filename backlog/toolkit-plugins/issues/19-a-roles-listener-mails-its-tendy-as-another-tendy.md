ID: PLUG-19
Status: ready-for-agent
Type: bug
Created: 2026-12-03
Project: toolkit-plugins
Spec: [Sharing toolkits as plugins](../plan.md)

# A role's listener mails its own Tendy as "another Tendy"

**Why**: the keeper role's listener wakes its idle Tendy with `tend.mail`. A role's listener runs as the Tendy itself, so the mail's envelope reads "Mail from <name>, another Tendy in Home" with the Tendy's own name. Seen on the daemon's bench on 3 Dec. The wording is the daemon's (`apps/daemon/src/mail/index.ts`).

**What**: mail that a Tendy's own role or toolkit code sends to that Tendy is headed as from Tend's code, naming the role or toolkit, never as from another Tendy.

**How**: the envelope is worded from who the sender is to the receiver: the same Tendy means its own code.

**How it is proved**: the daemon's mail test gains a listener that mails its own Tendy; the envelope names the role and no other Tendy.

- 3 Dec, 05:54 (FD-R518): filed, not built.

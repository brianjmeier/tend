ID: PLUG-19
Status: in-review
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
- 2026-12-09: built; differs: the runtime decides it where the call is made, from `madeBy` and the toolkit of the call: mail or an fyi a role's listener, a toolkit's listener or a listener the Tendy wrote sends its own Tendy carries that code in the letter (`MailAbout` `code`), so the envelope, the person's transcript and a hand-off all read "Tend, by the code of the role keeper" or "of the toolkit pr"; mail the Tendy's own call sends itself, `messages.mail` included, reads "from yourself, by a call of your own", never another Tendy. The envelope keeps a letter's code only when its sender is its receiver. The host's `mail` and `fyi` take the toolkit of the call (SDK 30), and the daemon's `mail` and `fyi` take only the code, so an fyi stays an fyi. Proved on the daemon bench (`apps/daemon/src/runtime/own-acts.test.ts`), with a role's, a toolkit's and a written listener and the Tendy's own call.

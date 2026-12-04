ID: PULL-21
Status: needs-triage
Type: bug
Created: 2026-12-04
Project: pull-requests
Spec: [Pull requests](../spec.md)

# A debt told to a Fixer is told once across a restart

**Why**: The Fixer role tells its Tendy what its pull request owes, then keeps that it told it (`tellOnce` in `roles/fixer/index.ts`: `messages.mail`, then `tend.store.put(TOLD, …)`). When the daemon stops between the two, the next daemon tells the same debt again as a new letter. A trace of the compose test "a debt the Fixer was told, once its telling is kept, is not told again after the daemon restarts" showed the order:
1. the program takes the letter;
2. the stop begins;
3. the conversation writes its rows, and `messages.mail` answers inside the stop;
4. the role's code after the mail never runs.

This is on main too. The test now waits for the kept telling before its restart, so it no longer covers the gap. `tellEnded` has the same mail-then-keep order. `tellNothing` sends an fyi, which takes no key.

## What exists

- `apps/daemon/src/mail/index.ts`: `send` takes a `key`. `keyed` keeps a receipt under `<under>/<sender>/sent/<hex of key>.json`. A second send with that key answers the first answer and delivers nothing, and the same key with another body is refused. Comments and asks use it.
- `packages/tend/src/tend.ts`: `Tend.mail(to, body)` and `Host.mail(tend, to, body)` take no key. The runtime binds them to `send(…, null, …)`.
- `toolkits/messages/index.ts`: the `messages.mail` tool takes `to` and `body` only.
- The role mails through the `messages.mail` tool, so supervisors judge the letter as the Tendy's own call. The Fixer test "a refused mail marks nothing, and the next look sends" stands on that.

**What**: A debt is told to its Fixer once: never twice and never lost, across a graceful stop and across a crash as far as the program boundary allows.

**How**: A key derived from the debt rides on the letter, and a retold letter with the same key is dropped where mail is delivered. Four choices, each with the builder's lean:

1. **Where the key enters.** A keyed mail on the SDK, `mailOnce(to, body, key)` on `Tend` and `Host`, bound to `send` with the key. Lean: this one, beside `mail`, so the many callers of `mail` stay as they are. The other way is a `key: string | null` on `mail` and every caller.
2. **Receipt names.** A key built from the debt (its pull request, head and findings) is longer than a file name may be once written in hex. Lean: name receipts by `world.crypto.digest` of the key. The receipts comments and asks keep today are renamed by that, once. A retry that spans the update then delivers its letter one more time.
3. **Supervision.** If the role mails through the SDK, supervisors no longer judge that letter. Lean: accept it. The letter goes from the Tendy's own role to the Tendy itself, as a listener's mail to its own Tendy already does. The refused-mail test moves to a mail the garden fake breaks. The other way is a `key` input on the `messages.mail` tool, which every agent then sees and has to learn.
4. **The crash gap.** The receipt is written after delivery. A graceful stop is covered, because the delivery finishes inside the stop as traced. A crash between the hand to the program and the receipt write still tells twice. Lean: accept it and say so in the SDK's words. Closing it needs a receipt kept before the hand, plus a way to tell, at the retry, whether the program took it. Mail rows carry no id today.

Then `tellOnce` and `tellEnded` mail with the key. The told record stays as the role's memory of what is current, but no longer guards against a second letter.

**How it is proved**:
- In the garden fake, a told record whose store write breaks once leaves exactly one letter after the next look.
- In compose, a stop held between the delivery and the role's store write leaves one letter after the restart, and the told record is kept by the second daemon.
- In the mail module, the same key twice delivers once, and the receipt's file name stays within a file name's length for a key of any length.

## Comments

- 4 Dec: filed from the deslop-carry lane on the lead's word. The double tell is outside that lane.

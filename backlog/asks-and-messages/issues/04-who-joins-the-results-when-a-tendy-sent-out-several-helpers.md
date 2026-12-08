ID: ASK-04
Status: done
Status was: needs-triage
Type: feature
Created: 2026-11-30
Project: asks-and-messages
Landed: c11bf19df2
Spec: [Asks and messages](../spec.md)

# Who joins the results when a Tendy sent out several helpers

**Why**: From FD-R294. He asked "is the simplicity plan done?" 46 minutes after nine reviewers had finished: their finish had not woken the session that was to join their reports. In Tend a Tendy that leaves its result tells nobody, by the ruling that a parent is never woken to relay. He would see each result's mark on the board himself, but the Tendy that sent the helpers out is not woken to join them.

**What**: Ruled 7 Dec: a result wakes the Tendy that started it, once; a Tendy that goes idle without one is reminded once, then its starter is told. The Tendy that sent the helpers out joins their results itself, woken by each.

**How**: Built as slice R of [Remove handing](../../own-toolkits/remove-handing.md): a start that tells its starter keeps `finishing/<tendy>`, and the daemon's `finishing` follower mails the starter.

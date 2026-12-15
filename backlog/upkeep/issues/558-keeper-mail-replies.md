# UPK-558 — Mail asks the keeper to reply with a tool it does not have

ID: UPK-558
Status: needs-triage
Type: bug
Created: 2026-12-15
Project: upkeep
Priority: P1

## Why

A Builder asked the keeper for a design review result before landing. The incoming letter said to reply with `messages.mail` if the keeper declined. The keeper got the review result but had no way to mail it back. Leaving a result wakes the keeper’s own starter, not the Builder waiting for an answer.

The mail header in `apps/daemon/src/mail/index.ts` tells recipients of ordinary mail from another Tendy to use `messages.mail`. The Messages toolkit is not a base toolkit. The keeper in `tests/own/roles/upkeep.ts` picks only `push.push`; its listener can send a notice to itself, but that does not give the keeper a reply tool.

## Decision

Should the keeper be able to send ordinary mail, or should it keep its current permissions? Ordinary mail can wake other Tendies, not just the sender. Without that permission, the letter must not promise a reply tool the recipient lacks. Neither choice turns a message into approval or replaces Upkeep’s review and landing checks.

## How it is proved

Load the keeper with the shipped toolkits and deliver a Builder’s request. Check the actual letter against the tools the keeper can call. If replies are allowed, show that a reply reaches the requesting Builder once, not the keeper’s starter. Otherwise show that the letter asks for no unavailable call. Preserve the sender’s identity, the distinction between mail and FYI, and existing permissions for other roles.

## Reports

- `dab95ef347a0` — one filing on 0.1.83, 15 December 2026 at 02:49 UTC.

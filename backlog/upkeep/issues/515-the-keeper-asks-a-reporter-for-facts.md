# UPK-515 — The keeper asks a reporter for facts, and the question needs nobody to end

ID: UPK-515
Status: ready-for-agent
Type: feature
Created: 2026-12-03
Project: upkeep
Blocked by: UPK-509

## Why

Ruled by 29 November (UPK-496, Comments): the keeper asks the reporter for facts and asks him only product decisions. It was built inside the keeper slice and taken out on 3 December (FD-R517): eleven of the nineteen findings of two independent reviews were in it. A question could outlive its ticket, wait for good behind an earlier one, lose a reply, or be told as answered when it was not. Until this lands the keeper writes `Status: needs-info` and names the missing fact in the ticket.

## What

The keeper asks one question of the Tendies that reported a ticket's troubles, each on the machine it filed from, and is handed what they wrote through `upkeep.next`.

- A question is one record on the reporter's machine: an id, the Tendy, the troubles, and when it arrived. It is live for two hours from then and ends by that machine's own clock, whatever else happens. There is no queue: a Tendy may hold several open questions, the mail names the question's id and the reply takes it.
- On the keeper's machine nothing kept can hold the ticket. Whether it waits on its reporters is derived: under two hours since asking by the keeper machine's own clock and no reply heard. After that it waits on the keeper again, with what was heard.
- A reply is kept as a fact until the ticket closes, and is shown to the keeper as evidence a reporter wrote, with the kind of sender and its machine, never inside a mail.
- A reporter is mailed the title of its own filing only. The keeper's question is quoted, closed off from the rest of the mail, and the mail's last line is Upkeep's own.
- With Automations off the same happens, only nobody is woken.

## How

The first build is the reference: branch `brian/upkeep-keeper` at 4ae9c06428 (`asking.ts`, `heard.ts`, `far.ts`, the pair tests in `apps/daemon/src/compose.test.ts`). Take its bounds, its mail words and its pair tests; leave its queue, its `mailed` stamp, its `open` lists, `closeHere` and every stored holding. The reviews and the advice that say why are beside the repository on the lead's machine (`upkeep-S4-REVIEW.md`, `upkeep-S4-REVIEW-3.md`, `upkeep-S4-STEP-BACK.md`); their findings are restated above.

## How it is proved

On both daemons: two reporters on the other machine both reply and both replies reach the keeper; a reporter that leaves, refuses mail or never answers, and a machine that is silent for a day, each leave the ticket with the keeper two hours on; a reply that comes late is still shown. The property test of the function that derives what a ticket waits on gains the reporter cases. No read writes a kept fact.

## Comments

- 3 Dec, 04:31 (FD-R517): filed when the keeper slice was rebuilt without it.

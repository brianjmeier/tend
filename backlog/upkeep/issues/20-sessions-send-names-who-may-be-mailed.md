# UPK-20 — sessions.send's schema and description say who can be mailed and accept their callsigns

ID: UPK-20
Status: done
Type: bug
Created: 2026-10-22
Project: upkeep

## Why

R-67 (report 54): an agent under a granted mail policy put a peer's callsign
or id in `sessions.send`'s `to` and the client refused it ("to: must be equal
to one of the allowed values"). The description promised "any session on this
daemon, named by its id or its callsign", but `to` only selects mail to the
person, and the tools projection narrowed `id` to an enum of granted session
ids, so a callsign the daemon would have resolved was refused client-side.

## What

- `packages/tend/src/catalogue.ts`: `to` is described as `Only "user": mail
  the person. To mail a session, put its id or callsign in id.`
- `apps/daemon/src/transport/procedures.ts` tools projection: under a granted
  mail policy, `id`'s enum adds each granted session's callsign, and the
  description says `You may mail only: <callsign (id)…>; others through the
  station that holds them.` instead of "any session on this daemon".
  Callsigns already resolve to ids (`withSessionIds`) before the grant check.
- `procedures.test.ts`: the projection names callsigns and the reachable
  sessions, and mail sent by callsign is delivered.

## Comments

- Landed in the commit that adds this ticket.

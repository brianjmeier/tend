# UPK-328 — A call Safety was stopped before judging is answered as unjudged and retryable, never as a final denial

ID: UPK-328
Status: done
Type: bug
Created: 2026-11-02
Project: upkeep

## Why

R-451 (report 266). During the devbox reboots on 2 Nov a Worker's planned edit was refused with "PERMISSION_DENIED ... Safety was stopped before it judged this call. ... Do not retry this call or variants to route around the decision". No verdict was ever given, but the agent treated it as final and Brian had to answer by hand in that Worker's chat. `CallVerdict` could only allow or deny, so Safety had no honest way to say it had not judged.

## What

- SDK: `CallVerdict` gains `{ unjudged: true, reason }`, and `CALL_VERDICT_SHAPES` lets a station read whether this Tend understands it. The catalogue text says an unavailable verdict never counts as a refusal.
- `call-gate.ts`: an unjudged answer is Decision kind "unavailable", journalled as such, with no refusal counted and no "do not retry"; the agent is told to make the same call again.
- While the call still waits, a checker that comes back as a new activation is asked once more and its real verdict is used. At most one re-ask; a checker that does not come back gets the retryable text.
- Safety: a judgement stopped by its signal, past its deadline, or cut by a reviewer crash settles as unjudged. A real deny stays `{ allow: false }` and still counts. A lasting provider refusal and a reviewer that never gives a verdict still reject, which the gate already answers as unavailable.
- On a Tend without `CALL_VERDICT_SHAPES`, Safety keeps today's behaviour, tested against a Tend lacking it.
- `docs/adr/2026-10-09-permission-gate.md` gains the amendment.

## Comments

- Fixed in the commit that carries this ticket (trailer `R-451 · UPK-328`). Size: install.

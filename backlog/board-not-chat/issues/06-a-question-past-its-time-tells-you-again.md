ID: BNC-06
Status: ready-for-human
Type: task
Created: 2026-11-24
Blocked by: ruling 6; BNC-03
Spec: [A board, not a chat](../spec.md), built by [the plan](../plan.md) as ASK-5

# A question past its time tells you again, once

**Why**: Two questions waited 46 minutes with no reply while their stakes grew. Tend notifies once when an ask arrives; an ask a Tendy raised carries a time an hour out, and nothing acts on it.

**What**: An open ask past its time is overdue, worked out from the daemon's clock. The card says how far past, and the app posts one notification for it. The asker is not woken.

**How it is proved**: with a controlled clock, one notification once the time passes, none for an ask answered in time. `apps/daemon/src/asks/index.test.ts`, `apps/app/src/asks/notices.test.tsx`. The phone is not covered: it has no push.

**Ref**: `toolkits/messages/index.ts:3`, `:41` (the hour), `apps/daemon/src/asks/index.ts:326` (only a program's question gets a timer), `apps/app/src/asks/notices.tsx:66-80` (one notification, for a new ask).

## Comments

ID: FRAME-20
Status: needs-triage
Type: task
Created: 2026-11-27
Project: upkeep
Blocked by: the first install being tested, and Brian's word (FD-R38)
Spec: [The app drawn from the kit](../spec.md)

# Two things that wait on the person sit only behind Details

**Why**: FRAME-17 moved Held here, the calls Safety refused and Databases behind a garden's Details press. Two of their rows wait on the person and raise no ask: a Databases row "waiting for room" (the person frees room with Release), and a listener's last failure in Held here. Until Details is opened neither is seen. A call Safety refused is not one of them: it raises an ask.

**What**: Each of the two is seen without opening Details, in the one colour that means "waits on you": as an ask, or as a count on the Details press. Which one is his to rule.

**How it is proved**: A garden with a database waiting for room and a listener that failed shows both waits on its page with Details closed.

**Ref**: `toolkits/databases`, the `holds` and `listed` parts, the `More` part FRAME-17 added.

## Comments

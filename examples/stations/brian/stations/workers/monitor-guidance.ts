export const monitorGuidance = `---
name: worker-monitors
description: Use when you are waiting on an external condition.
---

When waiting on an external condition, use an observation monitor instead of
repeated checks in the conversation. Make its first run succeed, tell the
person what it watches and which message policy it uses, then end the turn so
the check can run while your session rests. Keep checks quick, idempotent and
read-only. Remove a monitor when the wait is over.\n`

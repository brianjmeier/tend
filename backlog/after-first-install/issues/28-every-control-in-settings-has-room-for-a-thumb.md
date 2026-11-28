ID: AFTER-28
Status: todo
Type: improvement
Created: 2026-11-28
Project: upkeep
Blocked by: nothing
Spec: [After the first install](../spec.md)

# Every control in Settings has room for a thumb

**Why**: On a phone the choices and fields of Settings are 44 px tall (AFTER-15), but the switches are 30 by 16, the relay address field 114 by 24 with its placeholder cut, and the number fields inside their steppers 20 px tall.

**What**: On a touch device each switch, the relay address field and each number field is at least 44 px tall, and the relay field is wide enough for its placeholder. Desktop sizes do not change.

**How it is proved**: A test per control kind asserts the touch size class, as the tests of AFTER-15 do.

**Ref**: `apps/app/src/kit/`; `/Users/brianmeier/dev/tend-worktrees/eye4-REPORT.md`, item 6.

## Comments

ID: SAFE-2
Status: needs-decision
Type: feature
Created: 2026-12-21
Project: safety

# Letting every call through takes more than one confirmation

**Why**: Safety's gate has two values: it reviews each call, or it lets
every call through (`apps/daemon/src/settings/tend.ts`, "it is the fence
every call of a Tendy passes"). Letting every call through is the one
change that makes every other safeguard moot: after it, a Tendy can do by
itself whatever a proposal, a confirmation or a reviewer would have
stopped.

Today that change is one confirmation away. On a paired phone the Settings
page asks first and then writes it; on the computer the Settings page
writes it at once. A phone is the device most likely to be in someone
else's hand while unlocked.

A review on 21 December concluded that restricting what a phone may save
would stop no one, exactly because this change is already within a phone's
reach. The person agreed that this is the real weak point. The ruling that
a phone may read and change Home's settings stands.

**Proposed, not ruled**:

- Switching the gate to let every call through asks the person to type
  words that say what they are doing, on every device, the way an act that
  cannot be undone is confirmed. Switching back to reviewing each call
  needs nothing.
- A Tendy's proposal that holds this change is confirmed the same way, on
  its own card, never among other rows.
- The cover says plainly what stops being checked.

**To decide**:

- Whether typed words are the right weight, or the phone's own unlock (face
  or fingerprint) is better there.
- Whether the same applies to the other ways of reaching the same end, such
  as choosing no reviewer, which also turns Safety off.
- Whether a garden's own gate needs it, or only Home's.

**Done when**: on the computer and on a phone, the gate cannot be switched
to let every call through by one press or one tap; a proposal holding that
change cannot be saved with a set of other rows; switching back takes one
press.

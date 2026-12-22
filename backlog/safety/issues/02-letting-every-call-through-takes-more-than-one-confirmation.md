ID: SAFE-2
Status: in-review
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

Before this ticket that change was one confirmation away. On a paired phone
the Settings page asked first and then wrote it; on the computer it was
written at once. A phone is the device most likely to be in someone else's
hand while unlocked.

A review on 21 December concluded that restricting what a phone may save
would stop no one, exactly because this change is already within a phone's
reach. The person agreed that this is the real weak point. The ruling that
a phone may read and change Home's settings stands.

**Ruled on 22 December**:

- Typed words, on every device and for every garden's gate, not only Home's.
  Switching back to reviewing each call takes one press.
- A Tendy's proposal of it stands on its own card, never among other rows.
- Leaving a reviewer no account also turns Safety off, so it says so. It
  takes an ordinary confirmation, not typed words.
- First run and the setup tour stay as they are.

**What**:

- The words are `let every call through`, in any case. The Settings page, a
  board, a phone and a proposal's Save ask for them, and the cover says what
  stops being checked (`packages/protocol/src/safety-gate.ts`,
  `apps/app/src/settings/asked-change.ts`).
- The daemon takes the change only with those words and only on its own, in
  `settings.change` and on a proposal's Save, so a client that skips the
  cover cannot make it (`apps/daemon/src/settings/change.ts`). A Tendy that
  gives the words itself is refused.
- A change of Fallbacks that leaves a garden's reviewer no account says that
  Safety turns off there. Removing an account asks first on every screen,
  and says it for a garden whose reviewer has no other.

**Done when**: on the computer and on a phone, the gate cannot be switched
to let every call through by one press or one tap; a proposal holding that
change cannot be saved with a set of other rows; switching back takes one
press.

**Still open, none ruled on**:

- `settings.write` takes the change without the words, because first run and
  the setup tour use it. Only the computer's own app may call it.
- Three other ways stop checking without the typed words: moving a garden
  under one that lets every call through, an allow rule of `*`, and turning
  off the program a reviewer runs on.
- A linked machine on an older build refuses the switch until it is updated.
- Taking the gate of a garden above that has not been heard from needs the
  words, because it may let every call through.
- The page cannot tell whether the accounts left to a reviewer can run, only
  that there are some.
- A proposal made before this update that holds the change among other rows
  is refused on Save until its Safety row is put back, or it is dropped.

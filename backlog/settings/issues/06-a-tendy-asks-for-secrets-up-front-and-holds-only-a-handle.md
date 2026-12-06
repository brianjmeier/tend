ID: SET-06
Status: ready-for-agent
Type: feature
Created: 2026-12-05
Project: settings
Blocked by: SET-07
Spec: [Settings](../spec.md)

# A Tendy asks for the secrets it needs up front, the person types them on the board, and the Tendy holds only a handle

**Why**: Brian, 5 Dec: secrets are typed by the person and never seen by an agent. A Tendy asks for the secrets it needs up front; the typed text goes from the part to the daemon; the Tendy receives only a handle and passes it in `settings.change`; nothing is written until the person presses Save. Settings lists only secrets already kept, with Replace. Step 3 of [the flow](../prototype/settings-flow.html). Today the board's `SecretField` throws the typed words away (`apps/app/src/descriptions/parts/drawing.tsx`), and a Tendy is told to send the person to the settings page. This lands after SET-07, so a secret change waits on the review like every Tendy's set and no code is built for the old card.

**What**:

- A new tool, `secrets.ask {garden, ids}`, carried with `settings.change`. It opens an ask in the Tendy's name with one hidden entry per secret, drawn by the Needs you card every board has, and answers at once that it asked.
- The person types and answers. The Tendy gets a letter: the secret's label was typed, and the handle to pass. It never sees the text.
- `settings.change` takes `{id, secret: handle}` beside `{id, value, was}`. The set waits on the review; the secret's row reads "typed by you just now, kept for every garden when you Save", and its one press leaves it out of the set. Save keeps it.
- The Secrets section lists only kept secrets, each with where it is kept and Replace. Enter and Clear go. Replace is the person's own press and writes at once.

**How**:

- Protocol: `secrets.ask` (with tool, `unkept`) in `packages/protocol/src/procedures.ts`; the change shape in `packages/protocol/src/settings-change.ts` becomes a union of a value change and a secret change. `settings.secret` stays only for Replace. No new procedure carries the typed text: it goes by `asks.answer`.
- The ask: `secrets.ask` checks each id is a declared secret, then opens an ask in the asks store (`apps/daemon/src/asks/index.ts`) with one question per secret, titled by its label, with no options and `ownWords: "masked"`. The standard `Asks` part draws it with hidden entries (`SecretEntry`, `apps/app/src/kit/secret-entry.tsx`, as `decision.tsx` and `ask-card.tsx` already type a masked reply as a password) and answers it with the `answer` Act. Today a Tendy's ask takes only picks (`pickedOf`); a masked question with no options takes words, and only on an ask `secrets.ask` opened.
- The handle: before the answer is settled, kept, heard or mailed, the daemon swaps each masked reply for a handle from a store in `apps/daemon/src/settings/`, held in memory only: an id drawn from `packages/world`, bound to the garden, the secret id and the asking Tendy, timed by the injected clock. The settled ask, the stream, `heardPicks` and the letter hold the handle and never the text, as `keptOf` withholds a program's masked reply. A hidden answer is never kept for a machine that is away: `neverWritten` (`apps/daemon/src/compose.ts`, checked in `apps/daemon/src/machines/route.ts`) refuses it, and the person types again.
- The handle's life: it binds to the waiting change when `settings.change` accepts it; a second change naming it is refused. A Save that keeps it uses it up. A Drop, a newer change from the same Tendy, or its hour running out forgets it. A refused `settings.change`, or a Save refused by `was`, leaves it as it was. It is also refused when unknown, asked by another Tendy, for another garden or id, or from before a restart. `changeRefusal` in `apps/daemon/src/settings/change.ts` accepts a secret change only with a good handle. A garden whose Home's secrets are kept on another machine is refused, as `reachRefusal` refuses today.
- Save: SET-07's `settings.save` writes the settings first through `check` and `writeAll`, all or none, then keeps each secret through `keepSecret` (`apps/daemon/src/settings/index.ts`). `keepSecret` writes the secret store before its own commit and is not in `writeAll`'s, so the two are not one write: if `writeAll` refuses, nothing is kept and the handles stay; if a keep fails after, the settings stay written, the review stays with the secret row alone and its reason, and the letter says what was saved and what was not. A kept secret holds for every garden, as `keepSecret` takes no garden (spec lean 9).
- Words: the review row and the letter word a secret change with fixed words ("`<label>`: typed by you", "`<label>`: you left it out"), never `valueWords`, which has nothing to say of a handle.
- Subtract: the `SecretField` part (`packages/kit/src/parts/secretfield/` and its test, its drawing `apps/app/src/descriptions/parts/secretfield/` and its test, the `set secret` path in `apps/app/src/descriptions/parts/drawing.tsx`, the `"secret"` member of `Sets` and `SETS_WORDS.secret` in `packages/tend/src/describe.ts`, the `SecretField` description in `packages/tend/src/testing/contract.ts`, and its cases in `packages/kit/src/presses.test.ts` and `apps/app/src/descriptions/parts/fields.test.tsx`), and `SecretRow`/`SecretPresses` and `giveSecret`'s Enter and Clear in `apps/app/src/settings/declared.tsx` and `use-declared.ts`. Check first that no kept description names `SecretField`.

**How it is proved**:

- Daemon tests with the fake clock and ids: ask, answer, then `settings.change` with the handle keeps the secret only on Save; a Tendy's set holding only a secret handle writes nothing until Save; a second change naming the same handle, a handle from another Tendy, for another garden, after Drop, or 61 minutes later is refused with its reason; a `settings.change` refused for another reason leaves the handle usable.
- Save with a failing secret store: the settings are written, the secret row stays on the review, and the letter says which was kept.
- With a typed secret: the text is absent from the state doc, the asks store, the stream, every tool answer and every letter (assert on each).
- A masked words reply on a Tendy's ask that `secrets.ask` did not open is still refused. A hidden answer routed to a machine that is away is refused, never kept. A protocol test: `KEPT_NAMES` holds neither `secrets.ask` nor `settings.secret`.
- A drawn secrets ask sends the words only through the `answer` Act; `seen.acts` records no press carrying them.
- The Secrets section draws a kept Linear key with Replace and draws nothing for a missing one.
- Each test under 2 s. An independent reviewer before landing: this handles a credential.

**Ref**: the masked asks (`apps/daemon/src/asks/index.ts`: `isHidden`, `keptOf`, `hiddenAnswer`) are the mechanism. [SAFE-11](../../safety-databases/issues/11-a-credentials-module-like-the-one-before-gardens.md) keeps who may read a secret.

## Comments

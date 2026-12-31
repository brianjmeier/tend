# Model families and routes

Use the first eligible route in the effective list, or wait. Provider billing
is information, never priority. The examples here are not product defaults.

## Choices

A route names a provider on a machine, an exact catalog model or a family,
an effort and whether to accept the nearest supported effort. Each route
stands on its own. A single exact route needs no separate pin.

At Home, model families hold ordered members. A member can be an exact ID or
one pattern containing a single star. A pattern picks the highest matching
eligible ID in numeric name order, not by catalog position. Use exact members
where the vendor’s names do not reflect release order. A family has a stable
ID independent of its label. A missing family never becomes an exact model.

A one-turn choice expires after the turn. An individual choice replaces the
role preset, which replaces the nearest garden preset. Clearing a choice
restores the whole inherited list. An unavailable choice is not an empty one.
The picker and authorized Tendies use the same choice operation. The author
is recorded for provenance, not as an exclusive right to edit. Role checks,
garden scope, bans, the Safety reviewer and settings approvals still apply.

## Providers

A program runs a Tendy. A provider supplies models through one program on
one machine. The route references that provider by its stable ID. The picker
and Tendies choose from the same catalog. Neither needs to assemble a
credential or choose a program again. The program’s adapter handles sign-ins,
keys and programs that need no credentials.

Add sign-ins through the program’s own flow. Under Claude Code, **Add API key** accepts a label,
a key and an optional HTTPS origin for an Anthropic-compatible endpoint.
Saving the key makes it eligible immediately. There is no extra billing prompt.

The key goes into that machine’s secret store. The daemon keeps a public
reference and binds it to the endpoint and executable. A new key or named sign-in gets
a new identity even if it reuses a removed provider’s name. A provider using a
program’s own sign-in follows the current login on that machine.

The Claude Code adapter resolves the
key for model discovery and launch. The key stays out of argument lists,
helper files and the picker.

### What each program is signed in to

Each program signs in its own way. Its adapter states the way in one
[`ProgramAuth`](../../packages/programs/src/auth.ts), and the rest of Tend
reads that.

| Program     | Its own sign-ins | More sign-ins | API keys in Tend             |
| ----------- | ---------------- | ------------- | ---------------------------- |
| Claude Code | One              | A folder each | Yes, with an address         |
| Pi          | One per provider | No            | Yes, for a provider it lists |
| OpenCode    | One per provider | No            | No                           |
| Antigravity | One              | No            | No                           |

For Pi and OpenCode, Tend lists the providers from the models the program
itself offers. `openai-codex/gpt-6.1-luna` belongs to OpenAI Codex. A
provider appears when the program is signed in to it and goes when it is
not. Tend saves no list of its own. A limit may affect one provider or several
providers that use the same program sign-in.

What a sign-in is can be told from its saved name alone, by
[`heldBy`](../../packages/protocol/src/sign-ins.ts):

| Saved as              | Means                                      |
| --------------------- | ------------------------------------------ |
| `own`                 | The program itself                         |
| `signin.openai-codex` | The program's own sign-in to one provider  |
| A folder name         | One more sign-in to the same program       |
| `api.…`               | A key Tend holds                           |
| Any other name        | A name an add-on of yours turns into a key |

**A key for Pi** is for one provider Pi lists. Tend reads the address from
Pi's own settings and keeps it with the key. If Pi later uses another address,
Tend stops using the key until you add it again. An add-on of Pi's can change
the address too, so Pi stops before a request that would take the key anywhere
else. The key reaches Pi through its
environment and wins over a key Pi stored. The programs an agent starts do not
get it. Another program of the same person could still read it from Pi while Pi
runs, as it could read the keys Pi stores itself. Pi is asked for its models
with the key too, so the list matches what the key can run. OpenCode 2 ignores
a second key for a provider it is already signed in to, so Tend offers none
there.

A key given the name of an earlier saved name is held under that name, so its
daily reset, bans and limits stay. If Tend can then no longer use the key, work
on it waits. Until a key is added the saved name works as before, and a route can
name it.

A choice, match, ban or role limit saved on the program's own sign-in also
covers the providers it is signed in to.

A regional route constrains the provider Tend uses. A label such as
“EU West · ZDR” cannot establish data retention or the processing region
of a service. Those depend on the endpoint operator.

## One row per model

```text
Claude Code     opus (Claude Opus 5.6)   ─┐
                                         ├─ Opus 5.6 · High
Anthropic API   claude-opus-5-6          ─┘
EU West         sonnet-prod               → Review a match
```

The [catalog](../../apps/daemon/src/catalogs/index.ts) keeps separate
answers for Claude Code providers. The [identity rules](../../packages/protocol/src/provider-models.ts)
recognize versioned names and preserve snapshot dates, variants and context
suffixes. The picker lists the combined effort options. Each actual call
requires the selected effort unless that route allows the nearest supported level.

A gateway model shows who serves it and in which region, read from its ID:
`litellm/fireworks/global/kimi-k3` is Fireworks · Global. When the ID names
no region Tend knows, it says the region is unknown. The same gateway ID on two
keys or two machines is one model. Two regions are two models, each with its own row, and a
model chosen in one region runs only there.

A release chosen without a region also runs on a gateway that lists it in one,
on its configured provider. So when Claude Code is used up, Opus 5.5 can go on
through `gateway/anthropic/us/claude-opus-5-5`. **Keep separate** stops a
listing from being used this way. A program's "default" is not a model, so it is
not offered as one: leave the model open.

In **Model matches**, a person can match a deployment to a known model,
keep it separate, undo a decision or ask the garden’s Tendy to check it.
The Tendy receives catalog metadata and can propose a mapping through
Tend’s existing settings review. Changes to the recorded metadata invalidate
the match. An unresolved offer stays out of automatic selection.

## Routing

Resolve the effective choice once. Expand its rows in order against each
provider’s own allowed catalog. Expand family members in their saved order.
For example A/X, B/Y, A/Z stays in that order, even if B is a subscription
and A is metered. The picker uses the same candidate expansion as launch,
delivery and recovery. A running process, not a predicted launch, supplies
the current route. Recheck the choice and availability before switching.

A provider at its usage limit suspends all its rows. An overload can temporarily skip one
route for the current turn. If all eligible routes are spent, wake at the
first reset among them, not just the reset of the last failed provider.

A refusal before work begins can advance to another eligible provider.
After a transient failure the retry time applies to that turn alone.
If the next provider also fails, Tend can wake at the first retry time.
A content refusal stops the attempt. If output or a tool action has begun,
Tend reports the interruption and avoids automatically repeating the work.
A provider change starts a fresh session with a conversation handoff. Moving
between two providers one program is signed in to keeps the session.

A Tendy says it needs help while no chosen provider can run it, and stops
saying so as soon as one can. Trouble with the program itself stays until
the Tendy is told something or finishes a turn. Words that wait for a
provider start by themselves once one can run them. In a snoozed garden with
no program running they start when the snooze ends, also after a restart. Mail
that was only held for a free turn there starts as turns come free.

## Returning to a preferred route

```text
09:00  Claude A runs out until 10:00    → Claude B
09:10  Claude B runs out until 14:00    → API key
10:00  Claude A is eligible again       → check its catalog and limits
       API key idle                     → switch back now
       API key working                  → finish this turn, then check again
       Only key configured              → stay on the key
```

Tend checks the earliest reset among all eligible providers ahead of the
current one. A reset never sends a prompt. **Try again now** on a provider forgets its saved
limit, for usage that came back early. A sign-in still has to be done. A sign-in or catalog change can
also bring a provider back. If a limit changes or a launch fails, Tend
checks again after the new wait. A restart rebuilds the schedule from
current providers and saved usage limits. A return opens a fresh session
and includes the history with the next message.

## Existing installations

Legacy single choices still read their exact model, effort, and any saved
provider restriction, including the provider instance. Legacy automatic
choices use existing provider order without a billing sort. The legacy
field inheritance rule only combines two old records. Route lists are always
replaced as a unit. Removing and recreating a key does not rebind a route.

A model whose ID names a region used to join its release from other providers.
It is now a model of its own, so choose it again where you want that region.

On first open, Tend retires old provider orders and pools. Affected
garden presets and reviewers wait until you choose. One model or provider
chosen at Home frees every garden that was waiting. A choice in one garden
frees that garden, and a choice for one role frees that role. A Tendy that had
its own order follows its garden, and waits only while its garden does. The Safety reviewer keeps its own choice. A ban tied to a retired pool
applies everywhere until you give it a narrower scope.
Verify regional endpoints before sending work. A model that names no
provider stays with the program and cannot be chosen as a separate provider.

The [provider tests](../../apps/daemon/src/models/providers.test.ts) cover
priority, exact effort, locks and bans. The [daemon integration tests](../../apps/daemon/src/compose-model-choice.test.ts)
cover starts, restarts and default changes. The [picker tests](../../apps/app/src/kit/provider-picker.test.tsx)
cover individual and shared choices and match review.

# Pick a model once

A person chooses **Opus 5.6 · High** for Ash. If a subscription reaches
its limit, Tend looks for the same model and effort on another connection.
Ash keeps the choice. The picker shows where the next turn will run.
Model names and endpoints in these examples are illustrative.

## Choices

```text
Ash · Builder                          Settings → Programs and models

✓ Opus 5.6          Anthropic          Providers
  Sonnet 4.6        Anthropic            Claude Code    Subscription
  GPT-5.4           OpenAI               EU West        API key
Only this Tendy      Use default
                                       Default models
Effort    Low  Medium  [High]            Home           Sonnet 4.6
Provider  Subscriptions first ›          Builder        Opus 5.6

Next turn via Claude Code              Model matches   Review
```

- A press applies at once. There is nothing to save. If Tend refuses, the
  picker goes back to the choice before and says why.
- Changing the model or effort in a conversation changes that Tendy alone.
  Its children use their own defaults. **Use default** clears just the
  personal model and effort and resumes following changes to the default.
- A role preset applies across gardens, including future hires. Edit roles
  at Home. **Use garden** clears a role preset. A garden without its own
  preset follows its parent, up to Home.
- A provider lock is independent of the model. A model edit at any level
  preserves it. The provider menu shows the connection and, for a direct
  key, the endpoint. To remove a personal lock, choose the default provider
  setting there.

```text
Builder role · Opus 5.6 High              Willow garden · Sonnet 4.6 High
    ├── Ash   Builder today                   └── Moss   Reviewer with no preset
    └── Ivy   Builder hired tomorrow

Ash chooses Sonnet → only Ash changes
Ash chooses Use default → Ash follows Builder again
Builder uses garden → Ash and Ivy both follow Willow
```

## Connections

One provider is one sign-in or API key on a machine. Add sign-ins through
the program’s own flow. Under Claude Code, **Add API key** accepts a label,
a key and an optional HTTPS origin for an Anthropic-compatible endpoint.
Saving the key makes it eligible immediately. There is no extra billing prompt.

The key goes into that machine’s secret store. The daemon keeps a public
reference and binds it to the endpoint and executable. A new key or named sign-in gets
a new identity even if it reuses a removed provider’s name. A lock on a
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
not. Tend saves no list of its own. Work can be locked to one provider, and
each provider has its own usage limit.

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
on it waits. Until a key is added the saved name works as before, and work can be
locked to it.

A choice, match, ban or role limit saved on the program's own sign-in also
covers the providers it is signed in to.

A regional lock constrains the connection Tend uses. A label such as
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
answers for Claude Code connections. The [identity rules](../../packages/protocol/src/provider-models.ts)
recognize versioned names and preserve snapshot dates, variants and context
suffixes. The picker lists the combined effort options. Each actual call
requires a provider that offers the exact effort.

A gateway model shows who serves it and in which region, read from its ID:
`litellm/fireworks/global/kimi-k3` is Fireworks · Global. When the ID names
no region Tend knows, it says the region is unknown. The same gateway ID on two
keys or two machines is one model. Two regions are two models, each with its own row, and a
model chosen in one region runs only there.

A release chosen without a region also runs on a gateway that lists it in one,
in the usual provider order. So when Claude Code is used up, Opus 5.5 can go on
through `gateway/anthropic/us/claude-opus-5-5`. **Keep separate** stops a
listing from being used this way. A program's "default" is not a model, so it is
not offered as one: leave the model open.

In **Model matches**, a person can match a deployment to a known model,
keep it separate, undo a decision or ask the garden’s Tendy to check it.
The Tendy receives catalog metadata and can propose a mapping through
Tend’s existing settings review. Changes to the recorded metadata invalidate
the match. An unresolved offer stays out of automatic selection.

## Routing

```text
defaults = nearest garden values, falling back to Home
choice   = apply(defaults, role, personal)
           # model and effort move together, provider is independent

candidates = connected providers on this machine
if choice.lock:
    candidates = only the locked machine and connection

for provider in subscriptions, program-managed connections, then keys:
    if provider outside candidates or unavailable: continue
    offer = exact offer for the chosen model and effort
    if offer missing or either the raw or grouped ID is banned: continue
    if the role cannot use this provider and its tools: continue
    return provider, offer.rawId, choice.effort
return unavailable
```

[The daemon](../../apps/daemon/src/models/providers.ts) resolves the choice
at startup, on changes and before delivery. A blocked lock never falls through
to another credential. Disabling the last provider also blocks delivery to an open session.
If the selected release is unavailable, Tend keeps the selection. Only a missing setting allows the next default to apply.

A refusal before work begins can advance to another eligible provider.
After a transient failure the retry time applies to that turn alone.
If the next provider also fails, Tend can wake at the first retry time.
A content refusal stops the attempt. If output or a tool action has begun,
Tend reports the interruption and avoids automatically repeating the work.
A provider change starts a fresh session with a conversation handoff. Moving
between two providers one program is signed in to keeps the session.

A Tendy says it needs help while no chosen account can run it, and stops
saying so as soon as one can. Trouble with the program itself stays until
the Tendy is told something or finishes a turn. Words that wait for a
provider start by themselves once one can run them. In a snoozed garden with
no program running they start when the snooze ends, also after a restart. Mail
that was only held for a free turn there starts as turns come free.

## Returning from an API key

```text
09:00  Claude A runs out until 10:00    → Claude B
09:10  Claude B runs out until 14:00    → API key
10:00  Claude A is eligible again       → check its catalog and limits
       API key idle                     → switch back now
       API key working                  → finish this turn, then check again
       API key locked                   → stay on the key
```

Tend checks the earliest reset among all eligible providers ahead of the
current one. A reset never sends a prompt. **Try again now** on an account forgets its saved
limit, for usage that came back early. A sign-in still has to be done. A sign-in or catalog change can
also bring a provider back. If a limit changes or a launch fails, Tend
checks again after the new wait. A restart rebuilds the schedule from
current providers and saved usage limits. A return opens a fresh session
and includes the history with the next message.

## Existing installations

A model whose ID names a region used to join its release from other providers.
It is now a model of its own, so choose it again where you want that region.

On first open, Tend retires saved account orders and pools. Affected
garden presets and reviewers wait until you choose. One model or provider
chosen at Home frees every garden that was waiting. A choice in one garden
frees that garden, and a choice for one role frees that role. A Tendy that had
its own order follows its garden, and waits only while its garden does. The Safety reviewer keeps its own choice. A ban tied to a retired pool
applies everywhere until you give it a narrower scope.
Verify regional endpoints before sending work. A model that names no
provider stays with the program and cannot be locked.

The [provider tests](../../apps/daemon/src/models/providers.test.ts) cover
priority, exact effort, locks and bans. The [daemon integration tests](../../apps/daemon/src/compose-model-choice.test.ts)
cover starts, restarts and default changes. The [picker tests](../../apps/app/src/kit/provider-picker.test.tsx)
cover individual and shared choices and match review.

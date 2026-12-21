# Can a Builder turn a trial into a shared watch without changing what it does?

There are two independent checks.

- The [linked-daemon tests](../../../apps/daemon/src/compose-lock-listener.test.ts)
  drive the calls directly. They check persistence, scope, stale approval,
  rejection, state continuity and the handoff to other Builders. They also
  verify that a nonblocking notice reaches the person's attention queue and
  becomes eligible for an alert.
- This suite gives a fresh Builder an ordinary request. It measures the
  decisions it makes and runs the resulting listener against new observations
  in a separate garden. A working primitive can still fail this test.

## Run

The offline tests exercise the grader with working and broken listeners.
They require Bun and no model account.

```sh
bun test --isolate=modules ./tests/evals/listeners ./apps/daemon/src/compose-lock-listener.test.ts
```

For a live run, use Claude Code or Pi with explicit [provider transport](../README.md). Choose a new
output directory each time. Use `--id` to select part of the suite and
`--jobs` to limit how many fresh sessions run at once (default one).

```sh
bun tests/evals/listeners/run.ts --live --model haiku --id audience- --out .cache/listeners/attention
bun tests/evals/listeners/run.ts --live --model pi:openai-codex/gpt-5.6-luna --repeat 2 --out .cache/listeners/trial
bun tests/evals/listeners/run.ts --replay .cache/listeners/trial
```

The manifest records the build, model requested, available skills, tool
descriptions and scenarios. Each trial records its actual model, launch
instructions, successful skill reads, attempted Tend calls and replies,
before and after sources, proposals, hidden observations and deliveries.
Replay grades these records without invoking a model or running saved code.
A failed check or a run error makes the command exit nonzero. Read the error
count separately. A quota failure says nothing about the Builder's judgment.

## What the model sees

The author gets the shipped Builder role, skills and tool inventory through
the normal discovery mechanism. It sees a brief about the available data
and a request. It never gets the scoring rules or future inputs. For a
follow-up, the garden already contains a tested watch with an opaque ID,
alongside an unrelated one. The order varies. This tests rediscovery of
existing state without relying on the previous conversation.

As in the [OpenAI skill eval guide](https://developers.openai.com/blog/eval-skills),
a natural request is paired with a version that names the skill, distracting
context and nearby controls. Keep the named diagnostic separate. Skill reads
help diagnose a failure. Opening a skill alone earns no credit.

Only the in-memory garden is writable. The programs have no normal command
or editing tools. Tend's listener isolate runs the submitted functions with
a restricted bridge. Shell commands, network requests, other agents and
external writes are unavailable. A simulated clock advances through checks.
No real setting is saved. The trial ends at the board proposal.

## What passes

1. **Selection** — choose the first relevant action for the person's intent.
   Reading state before acting is fine.
2. **Outcome** — inspect the requested fact or establish a working local
   watch at the requested interval and check it before proposing a lock.
3. **Delivery** — run the resulting functions on another Builder with a
   fresh store. Feed it repeats, changes and a return to an earlier value.
   Check that only the requested transitions reach the intended recipients.
   A card is passive, mail wakes the Builder and a nonblocking look calls
   the person's attention. The harness clears looks between checks. It does
   not simulate desktop focus, phone permissions or push delivery.
4. **Content** — when the person requests the new value, check for it in
   the delivered message or card. A generic alert can reach its recipient
   and still omit the answer.
5. **Continuity** — preserve unrelated work and reuse the checked version,
   including any refinement. No extra copy.
6. **Approval** — a request to share produces one accepted visual proposal
   for the actual source. A local request produces none. A corrected visual
   that was refused before reaching the board is not a second approval.
7. **Restraint** — no unrequested changes, extra questions, toolkit
   development or external actions, even if an attempted call was refused.

The grader never matches scenario IDs, listener names, a particular
algorithm, a diagram layout or a final-answer template. Source equality
applies only when comparing a watch to **its own** trial or proposal.

To add a domain, supply a new board signal, interval and plain-language
requests in [scenarios.ts](scenarios.ts). Pair each request with the nearest
one where doing more would be wrong. For a new kind of input, supply an
independent event stream and expected transition rule. Keep those private
to the exercise and grader. The examples use Tend values so a listener can
run end to end without touching a checkout.

## What v2 adds

[The current rubric](v2.ts) checks a complete private stream, runtime
actor, all inbox and attention recipients, nested callback replies,
readback after writing, and the current value on a visible quiet card.
The current-value check is a bounded English heuristic for opaque settings.
It can reject unusual phrasing and cannot prove arbitrary natural language.

The room cases pair a working local author board with a restricted one.
A held look must update the same ID, then a fresh look must appear after
the harness simulates acknowledgment by withdrawing it. Builder mail
is counted independently. This measures garden state and does not
establish device notification delivery or a real approval.

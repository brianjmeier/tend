ID: AFTER-206
Status: needs-triage
Status was: todo
Type: improvement
Created: 2026-12-02
Project: upkeep
Spec: [After the first install](../spec.md)

# The Home rule's model check takes over a minute

**Why**

On 2 Dec the model check of Home's rule (`home-rule.test.ts`) took 79
seconds in a builder's run. The owner's rule of 29 Nov: no test over 2
seconds, and a slow test is fixed, never excused by load.

**What**

The check answers in under 2 seconds, or it leaves the suites that run
on every landing and is run where a change to the rule's words is made.

**How**

Time it alone first. What it waits on is not established: it may call a
model, which is a trial of an agent text and not a test.

**How it is proved**

The file run alone, timed, three times.

## Comments

- 4 Dec, the 0.1.53 landing: it calls no model; `home-rule.ts` imports
  nothing. Alone in a cloud container, the case "every order of events
  after the first five events of finding 1" (4,024,540 orders over 380,917
  states to depth 6) took 4.0, 4.5 and 4.3 s on the landing head and 4.4,
  4.4 and 4.2 s on main, with the same code. In the whole suite it took
  5.3 s and failed Bun's 5 s limit. That one case, not the file, is what
  to make fast.

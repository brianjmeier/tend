ID: AFTER-201
Status: needs-triage
Status was: todo
Type: feature
Created: 2026-12-02
Project: upkeep
Spec: [After the first install](../spec.md)

# Home keeps a default for where new gardens start

**Why**

The owner, 2 Dec, asked whether Home gets a setting for where new
gardens start: "Yes, a default. But home, the agent, can freely start
gardens whereever you ask."

His work may only run on one of his machines. Without a default, a
garden asked for with no machine named starts wherever the asking Tendy
runs, which was the wrong machine on 1 Dec (AFTER-196).

**What**

- A setting of Home: the machine new gardens start on when the start
  names none. A default only: a start that names a machine goes there,
  and Home's Tendy may start a garden on any linked machine it is asked
  to.
- The machines read tool (AFTER-196) says which machine is the default,
  so a Tendy reads it where it reads the machines.
- Core names no machine: the value is a linked machine picked from a
  list, never typed.

**How**

After AFTER-196 lands: the setting beside Home's other settings, read by
the start where it resolves a missing machine.

**How it is proved**

On two daemons: with the default set to the second machine, a start
with no machine named puts the garden there; a start naming the first
puts it on the first; with the default's machine not answering, the
start is refused in words that name it, never started elsewhere.

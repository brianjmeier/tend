ID: AFTER-104
Status: doing
Type: improvement
Created: 2026-11-30
Project: upkeep
Spec: [After the first install](../spec.md)

# A Tendy starts a Tendy with everything the start form can set

**Why**: 30 Nov: "it seems like we have redundancy on the tools then...why do we have a form and a tool to do the same thing but with different parameters. Could we unify?" The start form sends `tendies.start` a role, a parent, a name, a brief, a machine and a route. The tool `garden.start` takes a role, a brief and a place, and the SDK passes nothing for the name and the route and has no machine at all, so a Tendy on one machine cannot start one on another, name it, or say what it runs on. His standing rule: everything the page can do, an agent can do.

**What**: One input for a start, owned in one place, built by both doors. `garden.start` and `garden.startOnce` take what the form takes; every input is required and each choice Tend can make itself is a word the tool's says explains (this machine, follow the fallbacks, a name of Tend's choosing). `garden.about` with "you" lists the machines a start can name. A machine Tend does not link is refused with the closest names, as the form's is. The form looks and behaves as it does.

**How it is proved**: Through the toolkit's own interface: a start naming another linked machine reaches that machine with the same input the form sends for the same choices; a start with every "Tend's own" word does what the three-input tool did; an unknown machine is refused with the names it could have meant; `startOnce` asked twice with one key and the same full input answers the first Tendy. Not proved by tests: that the cheapest model fills the longer input right; that is a trial of its own.

**Ref**: FD-R234.

## Comments

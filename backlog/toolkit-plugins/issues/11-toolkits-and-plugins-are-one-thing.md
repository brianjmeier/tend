ID: PLUG-11
Status: needs-triage
Status was: todo
Type: spec
Created: 2026-12-02
Project: toolkit-plugins
Spec: [Sharing toolkits as plugins](../plan.md)

# Toolkits and plugins are one thing

**Why**

The owner, 2 Dec, asked whether the example toolkits should become a
plugin: "defer, eventually I want us to spec and discuss something
bigger: toolkits and plugin should be the same thing, they are too
similar and is unnecesary".

Today a toolkit is a folder of code a garden's roles carry, and a plugin
is a folder with a `plugin.json` taken from a git address or a path
through `plugins.look`, `plugins.propose` and `plugins.press`. Two
words, two ways in, for one idea: code that gives a Tendy tools.

**What**

A spec, written with the owner, before anything is built. Until then
nothing new is built on the difference: the examples stay examples, and
no example becomes a plugin.

**How**

Map what each has that the other lacks (where it comes from, who may
add it, how it is updated, what it may declare), then one proposal with
the owner's questions answered.

**How it is proved**

By the spec being agreed; tickets follow from it.

## Comments

- 2026-12-06: spec drafted with Brian in [flows-spec.md](../flows-spec.md): a person meets role, toolkit and flow; a flow is a skill plus hooks; the edges of a flow are code, never an agent's choice; six of his answers recorded, one still open. Tickets follow once he agrees it.
- 2026-12-06: Brian answered 5 (`needs` names toolkits only; an update's breaks are decided by the agent and the person) and ruled that "listener" stays the word: the spec says listeners, not hooks.
- 2026-12-09: OWN-21 (Tend brings your folder's toolkits up to its SDK) folded in as the v1 section "Your folder keeps up with Tend": a lock line per toolkit, refused at load is Needs you, behind is one quiet line, Update is PLUG-07's code, an agent only for a copy he changed. It takes PLUG-21's refusal in words with it.

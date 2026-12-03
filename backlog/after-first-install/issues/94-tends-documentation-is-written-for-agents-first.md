ID: AFTER-94
Status: needs-triage
Status was: todo
Type: feature
Created: 2026-11-30
Project: upkeep
Spec: [After the first install](../spec.md)

# Tend's documentation is written for agents first, drawn from the texts a Tendy reads

**Why**: On 30 Nov he said: "Documentation of tend in general should be agent first (you can see Solid 2.0 for an example of an agent first documented framework)." AFTER-91 gives a Tendy inside Tend its first words and a glossary behind `garden.about`. An agent that works on Tend from outside (in the repository, or writing a role or a toolkit in the person's folder) reads none of that: there is no README under `roles/` or `toolkits/`, and the only glossary a person can open is a table in the backlog.

**What**: What Solid 2.0 does that carries over, read from its repository, its package and its site: it opens with the trap an agent falls into ("Solid is not React"), in pairs of wrong and right; it ships the texts inside the versioned package, so they match the code beside them; its site serves one line per page for agents (`llms.txt`) and every page as plain text; a check fails on a citation that no longer resolves. What did not hold there: its cheatsheet and skills are neither generated nor tested and have drifted. So here: 1. One page for agents, generated from the glossary's own file and the shipped tools' descriptions, never written by hand, checked in and failing a test when it is stale. 2. It opens with the traps: Tend's Tendies are not the program's own subagents, mail is not the program's own messaging, the person reads boards and not the chat. 3. A short guide for writing a role or a toolkit in the person's folder, with one wrong and right pair per rule. 4. `AGENTS.md` points at the page in one line.

**How it is proved**: A test regenerates the page and fails when the checked-in copy differs. A fresh agent on a cheap model, given only the page, writes a toolkit with one tool into a scratch folder that type-checks against the SDK.

**Ref**: The Solid 2.0 reader's report of 30 Nov (in the lead's session): `packages/solid/skills/solid-2.0/SKILL.md`, `docs.solidjs.com/guides/ai-tools`, the root `AGENTS.md` of solidjs/solid. AFTER-91.

## Comments

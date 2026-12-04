ID: AFTER-195
Status: done
Status was: todo
Landed: 7b1e4acdec
Type: feature
Created: 2026-12-01
Project: upkeep
Spec: [After the first install](../spec.md)

# A garden is set up by asking its Tendy: what it could carry, and one press for the whole set

**Why**: The person, 1 Dec: "let's check all the toolkits that are there but not in my folder and help me intergarte them in my flow with something similar to what you are doing for the fork flow etc. I'm missing that part of user flow in tend where I get to use them. Adding them one by one on settings is not a good solution has to be agent friendly"

**What exists**:

- Code reaches a person's folder by a copy made by hand, or by `plugins.look`, `plugins.propose` and `plugins.press`: a Tendy proposes a plugin from a git address or a folder, the person presses. The examples in `tests/own` carry no `plugin.json`, so they cannot come that way, though the plugin plan says they become the first plugin.
- A role comes to carry a toolkit in a garden only on the settings page, under "Toolkits each role carries here", one role and one toolkit at a time. The setting is `roles.carry`. No tool writes it, so a Tendy cannot.
- What each toolkit is for is said only in `tests/own/README.md`, which `saving.where` points at. Nothing a Tendy calls lists what its garden could carry and what is carried already.

**What**: A lean, to be ruled by the person before it is built.

- One read: what this garden could carry. Each loaded toolkit a role here may carry, by name, with what it is for in one sentence, and which roles here carry it already and why (the role always does, or a garden set it). The sentence is the toolkit's own, from the skill it brings since AFTER-189, so nothing is said twice and core names no toolkit of the person's.
- One proposal: the set. A Tendy names the pairs of role and toolkit to add or take off in its own garden, and they go up as one card on its board in plain words ("The Fixer carries Step back and Follow-ups here"), with one press for the whole set. The press writes `roles.carry` through the code the settings page uses, with the same refusals in the same words.
- One skill on the garden toolkit that tells a Tendy when to do this: the person says how they want a garden to work, the Tendy reads what is on offer and proposes the set. No word of it names a toolkit.
- Each toolkit of the person's says when to use it in a skill of its own, as the review loop does since AFTER-189.

**Questions for the person**:

1. Does a Tendy set what its garden's roles carry, or only propose it for a press? The lean is the press: carrying a toolkit gives a role tools, listeners that run on a clock and sometimes a supervisor that refuses other calls, and plugins already work as "an agent proposes; only the person presses".
2. Which examples come into his folder with the next build. The lean: Step back (ruled, AFTER-194), Follow-ups and Approval. Project waits, since the fork from a plan (AFTER-189) does its job from the conversation he plans in. Holds waits for the merge train (AFTER-193), which holds merges by its own rule. Greeting, Notes, Presses and Pulls teach how a toolkit is written and are not flows.
3. Do the examples become a plugin, so that a later change to one arrives in his folder by a press and not by a copy made by hand. The lean is yes, after this ticket, as its own ticket.

**How**: `toolkits/garden` (the read, the proposal, the skill), `apps/daemon/src/settings/tend.ts` (`ROLES_CARRY`, the one write), `packages/tend/src/holding.ts` (`carriedRefusal`, `carriable`, `carriedWhy`), `apps/daemon/src/plugins/toolkit.ts` as the pattern for a proposal only the person presses. Built after AFTER-189 lands, since the sentence comes from a toolkit's skills.

**How it is proved**: To be written with the shape. At the least: a Tendy's proposal of two pairs is one card and one press; the press by anyone but the person is refused in words; a pair the settings page would refuse is refused by the tool in the same words; the settings page shows what the press wrote; a garden hosted on another machine is set up through the same call.
- 2026-12-02, the owner on "a role's carry": "then those are the role's toolkits...why another term? Agree with the lean. I also expect toolkits available to be listable like skills. Maybe with a special simbol or within the / list. I also just expect the agent to be able to list them and to know about them like they do with skills. So if I just mention one without the "command" they will fire regardless." So: (1) no surface a person reads says "carry": the setting is each role's toolkits in this garden, and the words in tools and refusals follow; (2) the proposal is one card and his press, as leaned; (3) the composer's `/` list shows the toolkits available here beside the skills, marked by their own glyph; (4) every Tendy is told at launch which toolkits exist here, by name with one sentence each, as it is told its skills, so naming one in plain words is enough: it uses one its role holds, and proposes the card for one it does not. The plugin question is deferred to AFTER-200.
- 2 Dec (FD-R442): the owner restated it: "manual steps should not be a thing [...] agent first", critical configuration waiting for his confirmation like a merge. A lane that had a toolkit declare its gardens was cancelled (AFTER-230). The slices proposed in a read-only map: settings read and change as tools taking a set of changes; a required critical mark on every setting and one card for the set; the head of a garden holding both as it comes; a toolkit's skill saying what its garden needs; MCP servers and accounts on the same path. Waits on two rulings: whether the head holds the settings tools as it comes, and which settings are critical.
- 2 Dec, 14:50 (FD-R449): slices 1 to 3 started on `brian/settings-tools` with the lead's leans from the owner's words: one card and one press for a set with anything critical in it, a required critical mark on every setting, the head of a garden holding the read and the change tool as it comes, a secret never through an agent.
- 2 Dec, 16:00 (FD-R453): slices 1 to 3 built on `brian/settings-tools`; two fix rounds from the lead's look and an independent review (the card words what the press writes, a Drop press, a place for the card on every head's board, two more critical rulings, the moved-value check inside the write). Not landed.
- 2 Dec, 18:03 (FD-R462): slices 1 to 3 landed on main through bab467808b after a third and last fix round. Slice 4 (a Tendy sets which program and model a role runs on, FD-R464) is being built on `brian/settings-models`.
- 2 Dec, 18:58 (FD-R473): slice 4 after two review reads: a role's models wait for the person's press like its program and account; nothing about what a role runs on is written at once. Being built on `brian/settings-models-land`.
- 2 Dec, 19:52 (FD-R476): slice 4 landed on main through 7b1e4acdec.
- 4 Dec: closed as landed. Brian, 4 Dec: "Close those 51." Evidence: 7b1e4acdec; slices 1 to 4, with bab467808b. Read from the code, not from a run.

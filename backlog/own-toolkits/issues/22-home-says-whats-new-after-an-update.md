ID: OWN-22
Status: needs-triage
Type: feature
Created: 2026-12-09
Project: own-toolkits
Blocked by: PLUG-30 on main (both change defineToolkit)
Spec: [Your own toolkits](../spec.md)

# Home says what is new after an update, and offers to set up a new toolkit

**Why**: 9 Dec, after `reviewers.setUp` (OWN-20): "we need a way from home to 'react to an update' and ask the user maybe without an agent really running, on the board: 'Want to take a look at what's new?' and if that's a new feature or a new toolkit the added, home should know and tell the user about it and ofer to set it up".

**What exists**

- The daemon knows the commit its build was made from (`apps/daemon/src/itself.ts`, `builtFromOf`), and the registry knows every toolkit it loaded, the person's own folder's included.
- An update's notes are only its build id (`notesOf` in `packages/protocol/src/update.ts`): nothing says what changed.
- A done ticket carries `Landed: <commit>` (`docs/agents/issue-tracker.md`), so the tickets landed between two builds can be listed by code.
- Home's board has a Needs you region and draws code-made descriptions; a press runs a tool as the person.
- `reviewers.setUpChoices` and `reviewers.setUp` (OWN-20) set a toolkit up from choices, by code alone.

**What goes**

- Nothing yet. Once this lands, the README steps for each toolkit in the person's folder.

**What is added**, lean, open to his ruling:

1. **The daemon notices an update by itself.** At start it compares the build and the loaded toolkits with what it kept from its last start. No agent turn.
2. **One card on Home's board**: "Tend is updated: 3 new things. Take a look?" Its press opens a What's new page that code draws.
3. **What the page lists**:
   - new toolkits, from the registry's difference, Tend's and the person's folder's (fully code);
   - one line per landing in plain words, from a source he picks (open below);
   - toolkits of his folder that this build refuses or that fell behind (PLUG-11's "Your folder keeps up with Tend", which OWN-21 folded into).
4. **"Set it up" on a new toolkit's line** runs its choices and setUp from the page itself, with no agent: the choices are drawn as a picker, and his pick calls setUp. It ends on the same one settings card. "Ask Home" stays beside it for when he wants to talk it through.
5. Seen once is seen: the card goes when the page is opened or dismissed, and is kept across restarts.

**Open, his to rule**

- **Where the words for "what is new" come from.**
  - (a) A required line that each landing writes in plain words, kept in a file the build packs. The Upkeep garden's landing asks for it, and "none" is an answer.
  - (b) The titles of tickets landed between the two builds, listed by code. This needs no extra writing, but the titles are written for builders.
  - (c) Only new toolkits and the build number.
  - Lean: (a), with (c) underneath it.
- **How the page finds a toolkit's setUp.** Either by the tool names `<toolkit>.setUpChoices` and `<toolkit>.setUp`, or by a `setUp` field declared to `defineToolkit` (option B of OWN-20). This page would be its second user, so lean: declare it now.
- **Whether a new feature of an existing toolkit can carry its own offer**, for example "Reviewers can now hand a review to its guardian: turn it on?".

**How it is proved**: A daemon started on build A, then on build B with one more toolkit: one card appears with no agent turn; the page lists the toolkit; Set it up draws its choices and, picked, leaves one settings card; a third start on B shows no card.

**Ref**: `apps/daemon/src/itself.ts`, `packages/protocol/src/update.ts`, `apps/daemon/src/registry/index.ts`, OWN-20, OWN-21.

## Comments
- 2026-12-09: ruled, where the words come from: "A line per landing". Each landing writes one line in plain words, or "none", kept in a file the build packs; new toolkits and the build number are listed by code beside them. Still open: how the page finds a toolkit's setUp (tool names or a declared field).
- 2026-12-09: ruled, how the page finds a toolkit's setUp: "Declared field". `defineToolkit` takes a `setUp` field (its choices and its run), and the page and Home read it from the registry; Reviewers' three tools move onto it (OWN-20, option B). The SDK change waits for PLUG-30's `results` field to land on main, as both change `defineToolkit`.
- 2026-12-09: ruled: "Wait for PLUG-30". Built once PLUG-30's `results` field is on main.
- 2026-12-09: the declared `setUp` field is the `setup` a toolkit declares in [flows-spec.md](../../toolkit-plugins/flows-spec.md) ("The toolkit declares its needs and setup"). Built here first for one toolkit; the spec's per-role carries and board are the same data `reviewers.setUp` writes today.
- 2026-12-09: item 6 of PLUG-11's "Your folder keeps up with Tend" is a last slice of this ticket, built once PLUG-41 and PLUG-42 land, so this ticket's core is not held: the page then lists the person's toolkits this build refuses (PLUG-41) and those known to be behind without a fetch (PLUG-42), in the same words.

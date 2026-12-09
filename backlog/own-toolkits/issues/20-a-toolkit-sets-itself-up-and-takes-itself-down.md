ID: OWN-20
Status: ready-for-agent
Type: feature
Created: 2026-12-09
Project: own-toolkits
Spec: [Your own toolkits](../spec.md)

# A toolkit sets itself up and takes itself down, when Home is asked

**Why**: 9 Dec, on setting up the Reviewers garden on the devbox: "the step of me having to create a garden manually for this to be used makes no sense to me. … I would like … to just ask home to set it up, and then the toolkit should have a script that runs and sets this up and does everything automatically and in a deterministic way. And if there's things that I need to choose, then it will ask home, and I make the choices agentically, and then it will run like the script with some parameters." Ruled the same day: a `setUp` tool written in the toolkit's own code (option A), not a recipe declared to the SDK yet; a matching `tearDown`: "yes"; the machine: "user picks".

**What exists**

- A toolkit's code calls other tools in its caller's hand with `tend.call`, so a tool Home calls acts as Home.
- `garden.machines` and `garden.repositories` list the machines and the repositories each holds; `garden.start` (`garden.startOnce` keeps it to one) makes a garden on a machine; `garden.chooseRepository` names its repository.
- `settings.read` and `settings.change` propose a garden's settings as one set, written all or none, on one card the person presses. Roles' carried toolkits (`roles.carry`), Automations and every toolkit setting go through it.
- `garden.end` ends a Tendy one level down.

**What goes**

- The "To use the reviewers in a garden" steps in the person's folder README: three hand steps become one ask to Home.
- Nothing in Tend: no new SDK field, no new protocol procedure.

**What is added**, Reviewers first:

- `reviewers.setUp`, in two calls. With what it still needs missing, it answers the questions code cannot answer, each with its choices filled in by code: the machine (from `garden.machines`), the repository on it (from `garden.repositories`), and Guardians (off, show, hand). Home asks the person and calls again with the answers.
- With every answer, code runs the steps in order. Each step looks first and does nothing when it is already so:
  1. the garden "Reviews: owner/repo" on that machine, started once;
  2. its repository chosen;
  3. one `settings.change`: the head carries Reviewers, Pull requests and GitHub; Automations on; Auto Review off; Guardians as answered. That is the card the person presses.
  4. with Guardians on hand: the same card offers the Reviewers toolkit on the heads of the gardens on that machine working in the same repository.
- Its answer: the garden, or the first step that was refused and why. Called again with the same answers it changes nothing; called on a half-done setup it does the rest.
- Auto Review is never turned on by `setUp`: it posts in the person's name, so only his press turns it on.
- `reviewers.tearDown`: the same steps backwards, each looking first: the carried toolkits and Guardians taken off on one card, then the garden ended with why. What its Reviewers posted on GitHub stays.

**How it is proved**: Through Home's hand on a scratch daemon with a pretend GitHub: the first call answers the three questions with their choices; the second makes the garden and asks one card; pressing it leaves the garden as the README's hand steps would; a second `setUp` changes nothing; a garden made by hand and half set up is finished; `tearDown` leaves no garden and no carried toolkit, and run twice refuses nothing. Not proved by tests: the devbox.

**Ref**: `tests/own/toolkits/reviewers/index.ts`, `packages/protocol/src/settings-change.ts`, `packages/protocol/src/procedures.ts` (`tendies.start`, `settings.change`), `apps/daemon/src/settings/tend.ts` (`ROLES_CARRY`, `AUTOMATIONS`). Option B, a `setup` declared to `defineToolkit` that Home and the settings page draw for any toolkit, waits for a second toolkit (review-loop or Upkeep) to need the same shape.

## Comments

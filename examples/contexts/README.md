# Editable context examples

Choose an example for something you want Tend to do. These directories are
ordinary source you can read, copy and change; they are not a workflow that Tend
requires you to adopt. Your context declares its machine, terminal, actions and
any automatic behavior. Tend hosts that code and displays what it publishes.

## Small starting points

| Example | What it demonstrates | Setup and behavior to review |
| --- | --- | --- |
| [Shells](shells/README.md) | One action opens one plain login shell. A small place to learn the context entry and session spawn. | The entry selects local Zellij and launches `bash -l` through `/usr/bin/env`. Install those programs or edit the terminal/launch to your own choice. It has no polling loop or external account. |
| [PR Babysitters](pr-babysitters/README.md) | A polling loop displays your open GitHub PRs; choosing Babysit starts a session. | Requires authenticated `gh`, `pi` and the selected terminal on the execution machine. Review `agentArgv` and `launchFor` in the entry, including your desired working directory and prompt. Polling reads GitHub and archives a babysitter after its PR closes; it does not start sessions. A selected agent can make external changes according to its tools and your instructions. |

These are the initial examples to discuss with the Builder, not an automatic
installation list. Shells needs no agent provider. PR Babysitters adds an external
account and agent setup only if that is useful to you.

## Other source to adapt deliberately

| Source | When it may be useful | What makes it a larger starting point |
| --- | --- | --- |
| [Planner](planner/README.md) | You want to view assigned Linear tickets and explicitly choose Plan. | Uses a `linear` executable supporting `api` with `--variables-json`, authenticated to your account, plus `pi` and the chosen terminal. Inspect `linear.ts` for the exact command contract; an arbitrary CLI with the same name may differ. The entry's loop reads tickets; Plan re-reads before spawning. |
| [PR Reviewers](pr-reviewers/README.md) | You want incoming GitHub review requests and owned review checkouts. | Requires `gh`, Git, `pi` and the selected terminal. Review `workspaces.ts`: checkouts live under the selected state root, and lifecycle hooks remove/recreate them. Merged PRs trigger archive/cleanup. The declared context ID is a constant, so a Builder copy needs an explicit identity edit before activation. |
| [Workers](workers/README.md) | You explicitly want automatic work on assigned Linear tickets. | This is active automation: its loop spawns or revives ticket sessions and archives sessions when tickets leave the active set. It also offers a user-only manual delegation action. Review that policy, account access, agent/provider configuration and costs before activation; it is not a passive list. |
| [Files](files/README.md) | You are authoring a view that needs rooted file actions. | Configure `TEND_FILES_ROOT` or explicit roots and any completion tooling. It supplies actions, not a file-browser view. Its backend imports helpers outside this directory, so copying this directory alone is not a self-contained example; carry and adapt the helper source deliberately. |
| [Delivery continuation](delivery-workflow/README.md) and [coordination](delivery-coordinator/README.md) | You have chosen to move a session between contexts or delegate separate work. | These are authored helper libraries. Supply your own `tend.context.ts`, machine and private state directories as their READMEs describe; they are not ready-made entries in the Builder's template list. Their policies and retained state are optional example code, not Tend workflow entities. |
| [Brian's Work configuration](brian/README.md) | You want to study a larger user's composition. | A sanitized reference snapshot with placeholder accounts, machines and paths, plus external setup assumptions. It is not a generic first-install default. |

The [Context Builder](context-builder/README.md) is itself editable source. Its
current source example needs configured template and draft locations. The existing
app installation affordance still asks for its source directory. The released
application hosts one native station from its bundle — Workers, the general
one under [brian/contexts/workers](brian/contexts/workers/README.md) with
nothing of Brian's in it; Settings lists it under Shipped with Configure (its
settings live in an overlay folder of yours), Fix with an agent, and Customize,
which copies the source here.

## Copy, configure and verify

1. Inspect the selected source and its imports before copying. A directory with
   `tend.context.ts` is an entry; a helper library without it needs one authored.
   Keep all source needed by that context and its optional view available to the
   public authoring/loading path. Do not copy accounts, credentials or machine
   paths from someone else's setup.
2. Inspect the destination and its Git state, including staged, unstaged and
   untracked work. Establish a recoverable baseline without overwriting edits or
   committing unrelated files. Keep credentials and generated/runtime state out
   of source commits. The Builder's [guidance](context-builder/guidance.ts) explains
   the same review and recovery responsibilities.
3. Give the copy a distinct declared `id` and title, then set its machine,
   terminal, launch/program and account configuration. Use the public
   `defineContext`, `local`/`ssh` and terminal interfaces; no core edit is needed.
   Editing your copy does not update this repository's original or other copies.
4. Before activation, discuss automatic actions, external writes, agent costs and
   resource cleanup. Compile the entry and view, then load through the available
   public authoring tools or normal context discovery. Compilation is not a
   successful runtime check. Keep publication request identities when an outcome
   is unconfirmed; inspect or recover the original attempt before another action
   that might create a session, checkout or context.
5. Observe the context and try the behavior you chose. Check errors, the actual
   session/checkout and relevant cleanup, then make a small source edit and verify
   it reloads without losing your changes. Record what ran and what remains
   unverified. A failed reload can retain the last working version, so visible
   content alone does not prove the edit is active.

Use reviewed Git diffs and scoped commits to inspect or undo source changes.
Reverting source does not undo an agent's external actions, close sessions, remove
checkouts or erase publication history. Review those effects separately through
the owning context's lifecycle/actions. Keep a context with cleanup obligations
available until its resources have been handled.

The examples include tests, but test doubles for an account or session do not prove
your CLI credentials, provider or terminal work. A real setup demonstration is
still required for the machine and tools you select. Optional composition guidance
for ordinary authorized agents lives in [../guidance](../guidance/README.md).

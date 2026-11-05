# Brian's Tend setup — reference snapshot

The one source of Brian's stations, sanitized. It lets an agent with only this
repository understand the authored workflow, and `scripts/sync-setup.ts` copies
it one way into the live setup (ai-sharing's `brian-setup/tend/contexts`).

## Start here

- `stations/workers/`: delegation, managed checkouts, lifecycle, and boards.
- `stations/fixers/` and `stations/reviewers/`: thin entries over `lib/pr-station/`, one pull-request engine (store, reviews, fixing, list and desk views). A `PrSide` says which PRs, lanes and actions each station has.
- `stations/shells/`: shell sessions on the Work machine.
- `stations/tunnels/`: local forwarding; a devbox Worker asks for a port through Workers' `requestTunnel`.
- `stations/pantry/`: the databases Workers use; a Worker asks for one through Workers' `database`.
- `stations/safety/`: the checker of Tend's permission gate — Pi's rules file, a lead's own word, then a reviewer conversation.
- `lib/`: shared workflow policy, process management, GitHub access, and durable state.
- `docs/`: selected workflow and board reference notes.

Station entries and views own the workflow; the shared libraries show how they
compose it. The existing relative `lib` links resolve entirely
inside this snapshot. No link points to ai-sharing or an installed configuration.

## The cheap model

`lib/cheap-model.ts` is the one seam for short one-shot questions to a cheap
model: `ask({ job, system, prompt, timeoutMs })` answers `{ text }` or
`{ trouble }`. It is built once with the command runner, a model per job
(`naming` from `namingModel`, `commentTriage` from `commentTriageModel`, the
default cheap model otherwise) and the station's model catalog. Before every
call it refuses a model the catalog prices above $0.50 per 1M input tokens, or
prices not at all; a job may lower that cap, never raise it. Naming Workers and
triaging standalone PR comments ask through it. Safety still picks and runs its
own reviewer model; it can adopt this seam later and keep its own model choice.

## The carried setup

Pantry carries the setup to the devbox: its `settings.json` names
`setupRoot` (the setup checkout's root) and `carryRequestsTo` (Workers), and
it declares `carries: [{ from: setupRoot,
slot: "setup", requestsTo: carryRequestsTo }]`. `.tend-carry` here belongs at
the setup root: it lists what travels (`pi/`, Claude Code's `CLAUDE.md`,
skills and agents, `tend/` less its stations, `scripts/`, `tools/`; never
`node_modules` or `.cache`), and its `run:` lines run on the devbox after
every carry — `scripts/link-carried-setup.sh` links `~/.pi` (its `agent`
entries, `tools` and `lessons.md`) and `~/.claude` entry by entry into the
slot, moves a real file or directory it would replace aside to
`~/.local/state/tend/pre-carry/` (under its path from `~`, numbered when an
earlier move holds the name) so nothing the machine held is lost, first
adds the lines only the devbox's own `lessons.md` held to the carried one so
they come back to the Mac as a `carry-conflict` like any devbox edit, drops
its links to Claude skills and agents the setup no longer has, and links the
slot itself at `~/.local/state/tend/carried/pantry/setup`, and
`scripts/install-carried-dependencies.sh` runs `bun install
--frozen-lockfile` where a carried `bun.lock` changed. The daemon carries it
only when its own `carryRoots` holds the setup root. A relative `setupRoot`
is joined to the stations root as the daemon was given it, not its real
path: when the stations directory is reached through a link (as
`~/.config/tend/contexts` is), give `setupRoot` as an absolute path. A file edited on the
devbox is never overwritten: Workers gets a `carry-conflict` request, starts
a Worker that merges in the slot and stages the subtree with `replaceStation
{ stationId: "pantry", carried: { slot, path }, message }`, and one *Allow*
press writes it into the setup on the Mac, with History.

## Agent policy

`agent-policy.json` is the setup's agent policy: the default agent (Claude
Code on `claude-opus-5-5` at medium effort on the person's own subscription),
and named ladders under `ladders`, each with the stations it serves and its
rules (a usage warning changes nothing; a spent limit moves the
conversation; compaction from 20% full — also the floor Fixers' and Reviewers'
cold compaction reads; back when the limit resets): a ladder never stands
without its rules. A ladder names its stations by id, or says
`"stations": "rest"` to serve every station no other ladder names, so a
station that appears later, such as a `wf-*` workflow station, has it at
once; one ladder per machine may serve the rest. A ladder may not serve a
station whose fence it crosses, and the rest ladder leaves such a station
out: it has no fallback, as does every station when no ladder serves the
rest.

On the devbox:

- `workers` serves Workers and Backlog: Claude Code on `work`, Claude Code on
  the machine's own sign-in (Brian's personal account), Pi on the `tend-base`
  key, Pi on `tend-backup`, all Claude Opus at medium. A refused turn moves to
  Kimi on `tend-base`.
- `prs` serves Fixers and Reviewers: Pi on the `tend-prs` key alone, inside their fence.
- `us-only` serves no station: `tend-base` then `tend-backup`, for a
  conversation the person pins to keep on US-hosted models.
- `default` serves the rest (Pantry, Retrospective, Safety, Shells, Tunnels
  and every `wf-*` workflow station): Pi's own Kimi. Upkeep's fence refuses
  it, so Upkeep has no fallback here.

Each Pi rung names a LiteLLM key tag. When a key spends its budget (a 429
`budget_exceeded`), the conversation moves to the next free rung, so a spent
`tend-base` falls back to `tend-backup`, and moves back up once the budget
resets at 00:00 UTC; Fixers and Reviewers, with one rung, hold until then. Each ladder also
probes every key it walks (`workers` and `us-only` probe `tend-base` and
`tend-backup`, `prs` probes `tend-prs`) with Opus, effort off, every 10
minutes, so a key whose budget is back returns before 00:00 UTC.

On the Mac, `default` serves the rest, leaving out Fixers and Reviewers, whose fence refuses
it, and `upkeep` serves Upkeep without LiteLLM, inside its fence; both keep
Pi on the Mac's own ChatGPT plan as a rung.

Each machine's policy also declares `mcpServers`: the MCP servers every
program Tend launches there gets beside Tend's own, by name, a remote
`{ "url" }` or a stdio `{ "command", "args" }`. Both machines declare Caras
(`https://mcp.caras.app/mcp`), so it is declared here and not in Pi's
`mcp.json` or Claude Code's settings. Each program signs in to a remote
server with its own OAuth and keeps the token in its own home; Tend never
holds it:

- Claude Code: in a shell on the machine, `claude --mcp-config
  '{"mcpServers":{"caras":{"type":"http","url":"https://mcp.caras.app/mcp"}}}'`,
  then `/mcp`, *caras*, *Authenticate*. Do it once per account home Tend runs
  Claude Code on (`CLAUDE_CONFIG_DIR` of `work` as well as the machine's own).
- Codex: `codex -c 'mcp_servers.caras.url="https://mcp.caras.app/mcp"' mcp login caras`.
- OpenCode: `OPENCODE_CONFIG_CONTENT='{"mcp":{"caras":{"type":"remote","url":"https://mcp.caras.app/mcp"}}}' opencode mcp auth caras`.
- Pi: in a Tend conversation on Pi, send `/mcp login caras`; Tend's extension
  registers the server, so `pi mcp login` in a shell does not know it. Pi
  keeps the token by server name and URL, so a sign-in from any interactive
  `pi` that names `caras` at that URL counts too, which is the way when the
  sign-in needs its redirected URL pasted back.

`agent-credentials.json` names, per machine, the credentials those ladders
run on (Settings › Agents › Accounts): the Claude Code account home `work`,
and the Pi key tags `tend-prs`, `tend-base` and `tend-backup`,
each with its declared budget reset. A key tag names a LiteLLM key: tag
the devbox keys first (`litellm-key tag tend-prs`, and the same for
`tend-base` and `tend-backup`). Its `permissions` name
the Safety station as the checker of Tend's permission gate and gate the
`tend` door; add `claude-code`, `codex`, `opencode` or `pi` to `gated` to
have those programs' own tool calls judged too. It is not
station code and Tend reads no copy of it. The file holds one policy per
machine, keyed by machine id, because what a program means differs by
machine: the Mac's Pi is signed in to ChatGPT, so its ladder falls back to
Pi on `openai-codex` / `gpt-6.1-sol` before LiteLLM, while the devbox's Pi is
not. The setup writes each into the policy Settings › Agents edits for that
machine, through the `agents.configure` procedure, from the Mac:

```sh
jq -c 'to_entries[] | .key as $machine | .value | to_entries[] | .key as $program | .value | to_entries[] | {machine: $machine, program: $program, name: .key, availability: .value}' agent-credentials.json | while read -r credential; do tend call accounts.add --input "$(jq -c 'del(.availability)' <<<"$credential")"; tend call accounts.schedule --input "$credential"; done
jq -c 'to_entries[] | .value + {machine: .key}' agent-policy.json | while read -r change; do tend call agents.configure --input "$change"; done
```

Credentials first, so every rung's credential is there before a
conversation reaches it. Applied again, `accounts.add` says the name already
exists and `accounts.schedule` writes the same reset: nothing changes.

The Mac daemon sends each write to the machine it names. Each key in a
machine's policy replaces that field whole, so applying it again changes
nothing; a change made in Settings › Agents afterwards stands until the file
is applied again. The ai-sharing setup applies it the same way after it
syncs the stations.

## Syncing the live setup

`bun scripts/sync-setup.ts <setup>/contexts` copies each station folder into
`contexts/<station>/` and `lib/` into every `contexts/<station>/lib/` and the
setup's `lib/`, whole, and deletes what this tree no longer has. A station's
`settings.json` and `example-settings.ts` hold the setup's own machine values,
so they are copied only where the setup has none; `types/` and `node_modules/`
are never touched. Before writing it type-checks the synced stations against the
station types of the daemon that runs (`tend call stations.types`: the daemon
installs its build's types, Bun's included, into its config directory when it
starts) and runs this tree's tests, and writes nothing when either fails. It
refuses, naming both builds, when those types were installed by another build
than the one running. A daemon too old to answer `stations.types` is checked as
before, against the setup's own `<setup>/types`. `--check` lists every drifted
file and exits non-zero.

The setup's `scripts/install-runtime-types.ts` is no longer needed for sync-setup:
Bun's types now come with the daemon's, so it can go once the installed daemon
answers `stations.types`.

## What was sanitized

GitHub owners, organization references, identifiable reviewer handles, Linear
workspace identifiers, SSH aliases, and user home paths use example values.
Workflow names and behavior remain recognizable. Repository origins and absolute
paths are placeholders; configure them before trying to run these stations.

Only selected tracked source files were copied, using their current working-tree
contents. Local receipts, hidden profile state, backups, generated declarations,
old handoff/live-acceptance notes, migration manifests with session IDs, and the
live-work fixture were omitted. The source repository’s test harness is
omitted: it assumes its separate execution environment. The typecheck helper
copies the complete Bun declarations from this repository's dependencies
when checking an installed setup; it maintains no partial Bun API shim.
No credentials, logs, transcripts, or environment
files are included. Secret-pattern and high-entropy checks were reviewed before
committing this snapshot; future refreshes need the same review.

The historical notes describe the source setup and may mention external tooling.
Pi workflow profiles, the `tunnel` helper, authentication, and machine bootstrap
are supplied by that environment and are not bundled here. This directory is for
reference; it does not install or activate anything by being present in Tend.

## Verification

From the Tend repository root:

```sh
bun run check-types:examples
```

Refresh by copying source again and reapplying sanitization. Do not copy runtime
state or unsanitized backups into this repository or its Git history.

Work is the only active configuration. The profile selector and separate Personal
PR implementation were removed; machine, model, and repository dependencies live
in `lib/workflow-profile.ts`. PR state stays in station-owned files, not Tend core.

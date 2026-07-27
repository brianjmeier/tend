# PR Medics context

Status: optional example, **not installed and not active**. It only runs if
you copy this directory into a daemon's configured contexts directory —
`~/.config/tend/contexts` on a laptop, or `~/.tend/contexts` on a remote home —
and even then every GitHub mutation command refuses until `githubMutations` is
set to `"enabled"` in `tend.context.ts`. The watcher and the default medic
program are read-only regardless.

This is the successor to the [pr-fleet](../pr-fleet/) example. Both descend
from the same single-script PR babysitting workflow (a chat-session coordinator
that triaged open PRs, dispatched model-routed fix agents, and armed
outage-hardened monitors). pr-fleet proved the loop translates into a Tend
context; its own verdict then named the gaps that remained. pr-medics closes
them:

| Pain point in the original workflow | pr-medics answer |
| -- | -- |
| Improvised monitors died twice with chat-session restarts | The watcher loop lives in the Tend daemon and survives every client restart |
| Fix agents ran on the laptop, in the coordinator's lap | The context is plain local execution and installs by copy, so putting the directory in a devbox home's `~/.tend/contexts/` puts every **medic session** on that box, next to the repo clone |
| Fixers returned unstructured output the coordinator had to babysit | Medics **handwrite their status** straight to the Tend agent API, so the canvas shows "medic #2862 on dev-brian: ci failing: ADR Approval Gate …" live |
| "State I can't classify" silently retried forever | The wake path is wired: repeated fleet-snapshot failures dispatch one **triage** reasoning session whose brief includes patching this very context (the daemon validates and hot-swaps edits) |
| Policy by prompt discipline | Mutations only through typed, audited commands (`request-review` pool-bounded in the schema, `merge` re-verified against a fresh snapshot), all behind the `githubMutations` switch |

## How a medic reports its status

A session's agent capability is minted by the daemon that spawns it, on that
daemon's own machine, so a medic reaches the agent API natively wherever this
context is installed. There is no relay and no ssh hop: `medic.sh` reads
`TEND_AGENT_CAPABILITY_FILE`, takes the `socketPath` and `token` it names, and
posts `{"action":"set-status", …}` to `/v1/agent/sessions/manage` over that unix
socket.

The status is assembled into a JSON body by hand, so the program strips rather
than escapes: a status is printable ASCII, one line, no quote, no backslash, at
most 160 characters. GitHub hands back check names it did not promise anything
about, and a quote in one of them would otherwise escape the string and the
update would fail invisibly — `pr-medics.test.ts` runs the program against a
fake `gh` and a fake agent socket to prove it doesn't.

`medic.sh` is embedded in `medic-programs.ts` and written into the context's
state directory at setup — bundled context code has no stable on-disk path to
launch from, so the context provisions its own runtime files.

The default program is a read-only diagnosis (`gh pr view` of CI, mergeability,
review decision). Swap `medicLaunch` to run a real fix harness; anything it runs
inherits the same capability and can handwrite status the same way.

## Requirements

Wherever the context is installed: `gh` (authenticated), `bash`, and `curl` on
the daemon's PATH. Nothing else, and nothing on any other machine.

## Verified end-to-end (2026-07-16)

Against the previous relay-based launch, a daemon with this context (isolated
socket/registry/state) watched `get-theo-ai/monorepo`, classified 15 open PRs on
its first poll, dispatched `medic #2862` (needs-fix: ADR gate failing +
conflicts), and the session's agent status arrived through the real agent-API
path ~23s after dispatch, observed via `GET /v1/sessions`:

```
medic #2862 on dev-brian: ci failing: ADR Approval Gate - CONFLICTING - review REVIEW_REQUIRED
```

The same status, now written by the medic itself rather than bridged, is what a
live run on a daemon home re-proves.

`bun test examples/contexts/pr-medics/` covers the pure parts — classification
rules, two-poll debounce, wake-threshold behavior, the fleet board — and runs
the medic program for real against a fake `gh` and a fake agent socket.

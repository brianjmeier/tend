# PR Medics context

Status: optional example, **not installed and not active**. It only runs if
you copy this directory into your configured contexts directory (normally
`~/.config/tend/contexts`), and even then every GitHub mutation command
refuses until `githubMutations` is set to `"enabled"` in `tend.context.ts`.
The watcher and the default medic program are read-only regardless.

This is the remote-execution successor to the [pr-fleet](../pr-fleet/)
example. Both descend from the same single-script PR babysitting workflow (a
chat-session coordinator that triaged open PRs, dispatched model-routed fix
agents, and armed outage-hardened monitors). pr-fleet proved the loop
translates into a Tend context; its own verdict then named the gaps that
remained. pr-medics closes them:

| Pain point in the original workflow | pr-medics answer |
| -- | -- |
| Improvised monitors died twice with chat-session restarts | The watcher loop lives in the Tend daemon and survives every client restart |
| Fix agents ran on the laptop, in the coordinator's lap | Each actionable PR gets a **medic session** whose real work runs on a devbox over one-shot `ssh`, next to the repo clone |
| Fixers returned unstructured output the coordinator had to babysit | Medics **handwrite their status**: the remote program emits `@tend-status` marker lines and a local relay bridges them to the Tend agent API, so the canvas shows "medic #2862 on dev-brian: ci failing: ADR Approval Gate …" live |
| "State I can't classify" silently retried forever | The wake path is wired: repeated fleet-snapshot failures dispatch one **triage** reasoning session whose brief includes patching this very context (the daemon validates and hot-swaps edits) |
| Policy by prompt discipline | Mutations only through typed, audited commands (`request-review` pool-bounded in the schema, `merge` re-verified against a fresh snapshot), all behind the `githubMutations` switch |

## How a medic reports status from a remote host

Tend deliberately never forwards the local agent capability file to SSH
remotes, so a remote program cannot call the agent API directly. The medic
launch is therefore a **local relay** (`medic-relay.js`, run with bun inside
the session pane) that:

1. reads `TEND_AGENT_CAPABILITY_FILE` locally, exactly like any local agent;
2. pipes `medic-remote.sh` to the devbox over one-shot
   `ssh -o BatchMode=yes <host> bash -s` (OpenSSH config owns auth and proxy
   policy; up to two retries on transport failure);
3. mirrors every remote line into the pane, and forwards lines starting with
   `@tend-status ` to `POST /v1/agent/sessions/manage` as the session's
   handwritten status (sanitized to one line, ≤160 chars).

Both programs are embedded in `medic-programs.ts` and written into the
context's state directory at setup — bundled context code has no stable
on-disk path to launch from, so the context provisions its own runtime files.

The default remote program is a read-only diagnosis (`gh pr view` of CI,
mergeability, review decision). Swap `medicLaunch` to run a real fix harness;
keep the relay wrapping it if it should keep reporting status. Long-lived
interactive remote sessions can instead use Tend's built-in
`sessionExecution: { kind: "ssh", … }` (persistent remote Zellij via
autossh), at the cost of status reporting until a daemon-level agent bridge
exists.

## Requirements

- Local: `gh` (authenticated) and `bun` on the daemon's PATH, `ssh` with a
  config alias for the devbox.
- Remote: `gh` (authenticated) and `bash`. Nothing is installed remotely; the
  diagnosis script travels over stdin.

## Verified end-to-end (2026-07-16)

A daemon with this context (isolated socket/registry/state) watched
`get-theo-ai/monorepo`, classified 15 open PRs on its first poll, dispatched
`medic #2862` (needs-fix: ADR gate failing + conflicts), and the session's
agent status arrived through the real relay→agent-API path ~23s after
dispatch, observed via `GET /v1/sessions`:

```
medic #2862 on dev-brian: ci failing: ADR Approval Gate - CONFLICTING - review REVIEW_REQUIRED
```

`bun test examples/contexts/pr-medics/` covers the pure parts: classification
rules, two-poll debounce, wake-threshold behavior, and the marker protocol
shared by the two embedded programs.

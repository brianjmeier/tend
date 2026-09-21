# CFG-05 — Provider credentials: one seam, every host

ID: CFG-05
Status: ready-for-agent
Type: task
Priority: unprioritized
Created: 2026-09-20
Project: [Stations](../../stations/spec.md)
Spec: [Configuration without forks](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)

## Problem

Every provider a station talks to holds its credential its own way: `gh` and
`linear` through their CLIs' own stores, pi through its config, gcloud through
the sign-in envelope the desk carries, the PoC's Jev key through a git-ignored
`.env`, prs through `PRS_*` environment variables read in the context's
process. A station's code runs on whichever daemon hosts it — the Mac or a
remote machine — so a key read from the environment or a dotfile is a key that
must be placed on every host by hand, and a station moved to another machine
stops working without saying why. The open PRs add providers (Jev for ST-17
and the dynamic station view, Base UI is not one, the OpenCode Go endpoint of
the PoC) and each would add a fourth way.

## Outcome

One seam. A station asks the `Tend` handle for a named credential and gets it
on any host; the user enters it once, in Settings, through the secret-ask
envelope that already masks a secret in the conversation; the daemon that
hosts the station holds it in its own store and never writes it into a
station's source, a board, a ledger or a log. A missing credential is a
refusal in the daemon's words naming the provider and where to enter it.

## Acceptance criteria

- [ ] `tend.credentials.read(name)` (or the chosen name) on the `Tend` handle
  (`packages/tend/src/handle.ts`), typed, refusing with `The credential
  "<name>" is not entered; enter it in Settings › Credentials.` when absent.
- [ ] Settings › Credentials: one row per credential a hosted station
  declared (`defineStation({ credentials: ["TYPESAFE_API_KEY"] })` or the
  chosen shape), entered through the secret-ask envelope
  (`secretAskOf`, `ASK_KINDS` "secret"), shown as entered/not entered, never
  shown.
- [ ] The daemon's store: `$XDG_STATE_HOME/tend/credentials/` 0600, or the
  macOS keychain when the shell offers it — decide and record why.
- [ ] Every host: a station hosted on a remote machine reads the same
  credential — either the Mac's daemon forwards it over the machine link at
  activation (never persisted remotely) or each host holds its own and
  Settings says which hosts lack it. Decide and record why; the
  forwarding option needs the ownership ledger's host.
- [ ] Redaction: the credential's value never appears in `daemon.log`, a
  board, the ledger, a transfer snapshot or a session transcript; a test
  greps for it.
- [ ] ST-16's key, prs's `PRS_*`, and the Workers station's gcloud sign-in
  are migrated or their tickets say why not.

## Comments

- 2026-09-20 — Filed from Brian's ruling on the Jev key: "we should
  generalize how we hold keys and creds for any provider (specially looking
  at more providers coming up in other open PRs) and then reuse that. Lib
  client is weird because it would not work on remote devices." It would
  not: a lib client reads the hosting daemon's environment.

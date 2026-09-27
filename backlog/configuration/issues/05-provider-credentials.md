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

- [x] `tend.credentials.read(name)` (or the chosen name) on the `Tend` handle
  (`packages/tend/src/handle.ts`), typed, refusing with `The credential
  "<name>" is not entered; enter it in Settings › Credentials.` when absent.
- [x] Settings › Credentials: one row per credential a hosted station
  declared (`defineStation({ credentials: ["TYPESAFE_API_KEY"] })` or the
  chosen shape), entered through the secret-ask envelope
  (`secretAskOf`, `ASK_KINDS` "secret"), shown as entered/not entered, never
  shown.
- [x] The daemon's store: `$XDG_STATE_HOME/tend/credentials/` 0600, or the
  macOS keychain when the shell offers it — decide and record why.
- [x] Every host: a station hosted on a remote machine reads the same
  credential — either the Mac's daemon forwards it over the machine link at
  activation (never persisted remotely) or each host holds its own and
  Settings says which hosts lack it. Decide and record why; the
  forwarding option needs the ownership ledger's host. (Daemon half: each
  host's `credentials.list` answers its machine and entered/not entered;
  the Settings rows that say which host lacks one are CFG-05b.)
- [x] A declaration may say `writable: true` (read-only is the default), and
  `tend.credentials.write(name, value)` stores a new value only for the one
  station that declares it writable — a rotated refresh token.
- [x] Redaction: the credential's value never appears in `daemon.log`, a
  board, the ledger, a transfer snapshot or a session transcript; a test
  greps for it.
- [ ] ST-16's key, prs's `PRS_*`, and the Workers station's gcloud sign-in
  are migrated or their tickets say why not. Day is the first customer;
  migrating ST-16's key, `PRS_*` and the Workers gcloud sign-in onto the seam
  is follow-up work, not CFG-05a.

## Comments

- 2026-09-20 — Filed from Brian's ruling on the Jev key: "we should
  generalize how we hold keys and creds for any provider (specially looking
  at more providers coming up in other open PRs) and then reuse that. Lib
  client is weird because it would not work on remote devices." It would
  not: a lib client reads the hosting daemon's environment.
- 2026-09-23 — Brian's rulings, recorded here (from the Day plan's C1 and
  its readiness review):
  1. **Storage** is one 0600 file per credential under
     `$XDG_STATE_HOME/tend/credentials/` (the hosting daemon's state
     directory, in a 0700 directory) now, behind a `CredentialBackend` seam
     (`read`, `write`) a macOS keychain backend can fill later. No keychain
     code now.
  2. **Per host, never across the link.** Each host holds its own
     credentials; nothing forwards a value over the machine link. Day's
     Google token is minted on dev-brian by a consent flow that runs there
     and stays there.
  3. **A write, declared per credential.** `credentials: ["NAME",
     { name: "TOKEN", writable: true }]`; read-only is the default, and only
     the station the credential names — the one that declares it writable —
     may write it back. A rotating refresh token is the motivating case.
- 2026-09-23 — CFG-05a delivered the daemon and SDK half:
  `defineStation({ credentials })` (string shorthand or `{ name, writable }`,
  names in the station-id grammar, each once); `tend.credentials.read` and
  `tend.credentials.write` on the handle, handle-only (no wire verb, no agent
  tool, so no transcript can carry a value); the store
  (`apps/daemon/src/contexts/station-credentials.ts`); and two user-only
  procedures for the Settings rows: `credentials.list` →
  `{ machine, credentials: [{ name, entered, stations: [{ id, writable }] }] }`
  and `credentials.enter { name, value }` → `{}`. Refusals, in the daemon's
  words: absent → `The credential "<name>" is not entered; enter it in
  Settings › Credentials.`; undeclared read → `… is not one "<station>"
  declares; add it to credentials in defineStation.`; a write by another
  station → `… is written back only by "<writer>".`; a write nobody may make →
  `… is read-only; …`; two stations declaring the same name writable → the
  write refuses naming both. A session-owned context's handle holds no
  credentials. The redaction proof
  (`apps/daemon/src/test-support/credential-redaction.test.ts`) runs a real
  daemon, enters, reads, fails, rotates and reloads, then greps daemon.log,
  the state document and its kept generations, the pins, the change log,
  every wire answer, the board stream and a transfer snapshot for the value.
  Settings › Credentials (the rows, the secret-ask entry) is CFG-05b.
- 2026-09-23 — Brian's rulings for CFG-05b:
  1. **Remote credentials are status only on the Mac.** Settings ›
     Credentials shows every host's declared credentials as entered / not
     entered; a remote host's value is entered on that host itself (Day's
     Google token is minted by the station's consent flow on dev-brian).
     Only names and a yes/no cross the machine link, never a value. The Mac
     routes `credentials.list` to its remote daemons; it enters values only
     for its own host.
  2. **A paired phone may enter a credential**: `credentials.enter` stays
     gated like `stations.configure` (the user's, a device included; never
     an agent).
- 2026-09-23 — CFG-05b delivered Settings › Credentials.
  `credentials.list` answers `{ hosts: [{ machine, local, credentials }],
  unreachable: [{ machineId, detail }] }` on every daemon; the reading
  daemon's router fans it out to each machine, marks their hosts
  `local: false`, and names a machine it could not reach beside the hosts
  it could (h8). Each hop decodes through
  `packages/protocol/src/credentials-wire.ts`, which rebuilds every row from
  `name`, `entered` and the declaring stations' `id`/`writable` alone, so
  nothing else a far daemon answers crosses. `credentials.enter` is not
  routed: a value only ever reaches the store of the daemon that is asked.
  The section (`packages/renderer/src/shell/CredentialSettings.tsx`) groups
  rows per host — dot · name · declaring stations · entered / not entered;
  a local row's one lead press is the bare pencil glyph (Enter, or Replace
  once entered), which opens the secret ask's own masked field
  (`SecretField`, the field a `secret`-kind ask is answered through) under
  the row; ⏎ enters, the row flips, and the value is never drawn. A remote
  host's rows have no press and say the value is entered on that host.
  "Through the secret-ask envelope" is read as that field: Settings is not a
  conversation, so there is no pi dialog to wrap; the value rides
  `credentials.enter` and nothing else. The remaining criterion (ST-16's
  key, `PRS_*`, the Workers gcloud sign-in) stays open as follow-up work, as
  recorded above — it is not CFG-05b's.
- 2026-09-23 — CFG-05c, from Brian's rulings on CFG-05b's open questions:
  the Settings nav never drew a section's icon (the `SECTIONS` tuple's third
  column was read by nothing), so the column is deleted rather than given a
  key glyph; and the `secret` setting kind is gone from the SDK end to end — `setting.secret`, its
  `SettingField` member, `settingsOf`'s "not supported yet (CFG-05)"
  refusal, `isSettingsSchema`'s admission of it, and the kit sheet's disabled
  "Secrets arrive with CFG-05" field. A `{ kind: "secret" }` declaration is
  now an unknown kind: `defineStation` refuses it with "settings must be a
  record of setting.text/list/machine/switch declarations." A station that
  needs a secret declares `defineStation({ credentials })` and reads
  `tend.credentials.read`. The renderer's stations.list decoder, which
  admitted `secret` but not `switch`, now admits `switch` and refuses
  `secret`.
- 2026-09-24 — The last criterion is split into three follow-up tickets
  (Brian's ruling q12 on the Day Rulings page), each of which moves its
  provider onto this seam or records why not:
  [ST-21](../../stations/issues/21-inference-key-as-credential.md) — ST-16's
  inference key; [WC-14](../../workers-collaboration/issues/14-prs-variables-off-the-environment.md)
  — PRs' `PRS_*` variables (none of them a secret, so it asks whether they
  are settings or credentials);
  [WC-15](../../workers-collaboration/issues/15-gcloud-sign-in-and-credentials.md)
  — the Workers gcloud sign-in, whose token gcloud holds today. The
  daemon-wide time zone Day's plan needs (T10) is filed beside this ticket
  as [CFG-06](06-daemon-wide-time-zone.md) (ruling q05).

### Historical planning-branch notes carried from 242d0cac4

### 2026-09-22 — spec review

Spec: **minor-gaps**. Proposed status: **ready-for-agent**.
Ranked **#48 (P2)** in the 2026-09-22 prioritization.
Assignment: L · Opus 5.5 · high effort — Credential storage and cross-machine forwarding are security-adjacent design decisions with real ambiguity; confirmed still unbuilt (defineStation's settings.ts explicitly refuses secret-type settings 'until CFG-05'). An agent can prepare both options with tradeoffs, but the forwarding-vs-per-host choice may need Brian's sign-off before locking in a default.

Definition gaps:

- The storage backend choice (XDG state dir 0600 vs macOS keychain) is left as an open decision the implementer must make and record — no default is specified
- The remote-host distribution model (Mac forwards at activation vs each host provisioned independently) is left open with no default chosen; this has real security/UX consequences

Needs Brian:

- Whether remote-hosted stations get credentials forwarded from the Mac at activation, or each host must be provisioned independently — this changes both the security model and the Settings UI

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

2026-09-23 — Brian ruled: see decisions.md (2026-09-23, more rulings).

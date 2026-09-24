# WC-14 — PRs reads nothing from its process environment: `PRS_*` onto the station's declarations

ID: WC-14
Status: needs-triage
Type: task
Priority: unprioritized
Created: 2026-09-24
Blocked by: none
Spec: [Workers collaboration](../spec.md)
Project: [Stations](../../stations/spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: CFG-05's last open criterion, split out by Brian's ruling q12 (2026-09-24)

## Problem

PRs is told about its world by seven environment variables, read from the
process the context runs in: `settingsOf(process.env, …)` in
`examples/contexts/brian/lib/prs-settings.ts`, called by
`contexts/prs/context.ts` (`createPrsContext`) and again by
`contexts/workers/context.ts`, which hands PRs its sessions. They are
`PRS_DEV_LOGIN`, `PRS_REPOSITORY`, `PRS_WORKSPACE_REPO`, `PRS_REVIEW_BOT`
(default `coderabbitai`), `PRS_CAPACITY` (default 30),
`PRS_SELF_REVIEW_MODEL` and `PRS_SELF_REVIEW_THINKING_LEVEL`
(`contexts/prs/README.md`, Settings).

A value read from the environment is a value placed on every host by hand:
PRs hosted on dev-brian reads dev-brian's daemon environment, and a PRs moved
to another machine loses them without saying why — the problem
[CFG-05](../../configuration/issues/05-provider-credentials.md) was filed for.
Settings › Stations cannot show or change them, and an unset one falls back
silently (`PRS_DEV_LOGIN` to the profile's login or `"me"`).

Two facts shape the move:

- **None of the seven is a secret.** They are a login, two repository names,
  a bot's login, a number and a model route. GitHub access rides `gh`'s own
  store, which no `PRS_*` variable touches. CFG-05's credentials are for
  values the daemon must never log or draw; these are drawn on purpose.
- **PRs is a `defineContext`, not a `defineStation`**
  (`contexts/prs/tend.context.ts`). `defineStation({ credentials })` and
  `defineStation({ settings })` are the only declarations the daemon reads.

## Outcome

PRs's configuration is declared by the station and entered in Settings; no
`process.env` read remains in `lib/prs-settings.ts`, in PRs or in Workers'
use of it. What is a secret, if anything, is a CFG-05 credential; what is not
is a `setting.*`.

## Acceptance criteria

- [ ] PRs is authored with `defineStation`, or the ticket records why not.
- [ ] Each `PRS_*` value is declared on the station: `setting.text` /
  `setting.list` / `setting.switch` for configuration, a CFG-05 credential
  only for a secret. An unset required value is refused with the daemon's
  sentence (`… is not set — enter it in Settings › Stations or in
  prs/settings.json.`), not a silent default.
- [ ] `lib/prs-settings.ts` takes the declared values, not an environment;
  Workers reads PRs's settings through the same values (the station it hands
  sessions to), not through its own `process.env`.
- [ ] The prs and workers suites pass; `contexts/prs/README.md`'s Settings
  section names the declarations instead of the variables.
- [ ] The setup mirror is not touched by this ticket (no mirror into
  ai-sharing until Brian says).

## Open questions

- Brian's ruling q12 says "onto CFG-05 credentials". None of the seven is a
  secret: should they become station settings (drawn in Settings ›
  Stations), credentials (never drawn), or should the ticket split them?
- Should Tend hold the GitHub token as a credential, in place of `gh`'s own
  store, so a PRs moved to another host carries its access? That is a wider
  change than `PRS_*` and touches every `gh` call in `lib/github-argv.ts`.
- Workers reads `PRS_*` too. Does PRs own these settings and Workers read
  them from PRs, or does each station declare what it needs?

## Comments

- 2026-09-24 — Filed from Brian's ruling q12 on the Day Rulings page: file
  follow-up tickets now for moving ST-16's key, PRs' `PRS_*` variables and the
  Workers gcloud sign-in onto CFG-05 credentials.

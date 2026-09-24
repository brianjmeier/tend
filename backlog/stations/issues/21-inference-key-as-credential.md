# ST-21 — ST-16's inference key is a credential, entered in Settings › Credentials

ID: ST-21
Status: needs-triage
Type: task
Created: 2026-09-24
Blocked by: [ST-16](16-inference-endpoint.md) (needs-info: the provider, the model and the budget are Brian's)
Spec: [Stations](../spec.md)
Was: CFG-05's last open criterion, split out by Brian's ruling q12 (2026-09-24)

## Problem

[ST-16](16-inference-endpoint.md) asks for "endpoint and key in daemon-held
secrets, never in a context's source", written before a seam for secrets
existed. [CFG-05](../../configuration/issues/05-provider-credentials.md) is
that seam now: `defineStation({ credentials })` declares a name,
`tend.credentials.read(name)` answers it on the daemon that hosts the
station, the person enters it once in Settings › Credentials, and a redaction
test proves the value never reaches daemon.log, a board, the ledger, a
transfer snapshot or a transcript. Until ST-16 names its key against that
seam, it will grow a second way to hold a secret — and the PoC it came from
already has one: it reads `OPENCODE_GO_KEY` and Jev's `TYPESAFE_API_KEY`
from a git-ignored `poc/dynamic-station/.env` or the process environment
(`poc/dynamic-station/README.md`, `jev-client.ts`).

The seams do not line up as they stand. CFG-05's credentials are declared by
a station and read through that station's handle; ST-16's key is the
daemon's, used by `tend.infer(...)` on behalf of whichever station calls it,
and a station never holds it.

## Outcome

ST-16's key lives in the CFG-05 store, is entered through Settings ›
Credentials like any other, is refused in the daemon's words when absent, and
is covered by the same redaction proof. No `.env`, no environment variable,
no dotfile holds it.

## Acceptance criteria

- [ ] ST-16's acceptance criterion "endpoint and key in daemon-held secrets"
  is rewritten to name the CFG-05 store and Settings › Credentials.
- [ ] The key is read through `apps/daemon/src/contexts/station-credentials.ts`
  (or its `CredentialBackend` seam), never from `process.env` or a file of
  the caller's.
- [ ] Absent, a `tend.infer(...)` call is refused with CFG-05's sentence:
  `The credential "<name>" is not entered; enter it in Settings › Credentials.`
- [ ] The CFG-05 redaction test
  (`apps/daemon/src/test-support/credential-redaction.test.ts`) greps for the
  inference key too, including in an inference call's log line
  (`$XDG_STATE_HOME/tend/infer/*.jsonl`).
- [ ] Per host, never across the link (CFG-05 ruling 2): a station hosted on
  dev-brian calls with dev-brian's key.

## Open questions

- Who declares the key? (a) A daemon-owned credential no station declares,
  shown in Settings › Credentials under the daemon rather than a station;
  (b) the calling station declares it and `tend.infer` reads the caller's
  declaration, so every station that infers lists the key; (c) one station
  (say, the inference station) declares it and others call through it.
- Do the PoC's `.env` keys go away with the PoC, or does the PoC read them
  through the store as part of this ticket?

## Comments

- 2026-09-24 — Filed from Brian's ruling q12 on the Day Rulings page: file
  follow-up tickets now for moving ST-16's key, PRs' `PRS_*` variables and the
  Workers gcloud sign-in onto CFG-05 credentials. Blocked by ST-16 because the
  key does not exist until a provider is chosen.

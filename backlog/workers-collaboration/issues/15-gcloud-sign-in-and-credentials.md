# WC-15 — The Workers gcloud sign-in and CFG-05 credentials: move it, or say why not

ID: WC-15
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

A Worker gets Google Cloud access through a pi extension of Workers' own
(`examples/contexts/brian/contexts/workers/gcloud-auth.ts`, ridden in by
`withGcloudAuth` when the station's `gcloudAuth` switch is on).
`ask_gcloud_auth { mode, scope }` puts the agent's scope in front of the
person; on Allow it starts `gcloud auth [application-default] login
--no-launch-browser` on the Worker's machine, the device that pressed Allow
opens the sign-in address, and the code the person pastes into a masked
`secret` ask goes down gcloud's stdin and nowhere else. The agent hears
"Authenticated … as …" or "Not authenticated", never the code.
`ask_gcloud_revoke` confirms and revokes; nothing revokes on its own
(`contexts/workers/README.md`, the gcloud section).

So Tend holds no value today: the token gcloud mints lives in gcloud's own
configuration directory on the Worker's machine, shared by every session on
that machine, and outlives the Worker until someone revokes it.
[CFG-05](../../configuration/issues/05-provider-credentials.md) lists this
sign-in among the providers that "hold their credential their own way" and
leaves open whether it moves onto the seam or its ticket says why not.

What moving would mean is not obvious. CFG-05's credentials are values a
station declares, the person enters once in Settings › Credentials, and the
station's code reads through `tend.credentials.read`. The gcloud sign-in is a
per-scope, per-moment consent the person grants in the conversation, for one
agent's stated work, and the minted token is gcloud's. Workers is also a
`defineContext` (`contexts/workers/tend.context.ts`), and only
`defineStation` declares credentials.

## Outcome

Either the gcloud sign-in's token is held in the CFG-05 store of the host the
Worker runs on, entered and rotated through the seam, with the consent dance
unchanged for the agent — or this ticket records why the sign-in stays in
gcloud's own store, and CFG-05's last criterion closes on that record.

## Acceptance criteria

- [ ] A decision recorded in this ticket's Comments, from Brian, between the
  options below.
- [ ] If moved: the token (the `application-default` refresh token, the
  `login` account's, or both) is a writable credential Workers declares; the
  extension writes it through the seam after a successful sign-in and gcloud
  reads it from there for the Worker's session only; `ask_gcloud_revoke`
  clears it; the CFG-05 redaction test greps for it.
- [ ] If moved: the agent still never sees the code or the token — the
  `gcloud-auth.test.ts` suite (the extension against a fake gcloud) and the
  secret-ask cases in `contexts/workers/tend.view.test.tsx` and
  `packages/renderer/src/sessions/SessionSurface.test.tsx` pass unchanged.
- [ ] If not moved: CFG-05's last criterion records why, and links here.
- [ ] Per host, never across the link (CFG-05 ruling 2): a token minted on
  dev-brian stays on dev-brian.

## Open questions

- Move it or not? (a) Keep gcloud's own store: the sign-in is a consent per
  scope, not a configured key, and Tend never holding the token is the
  smaller surface. (b) Hold the token as a writable Workers credential, so
  Settings › Credentials shows whether a host is signed in and a revoke is
  one place. (c) Hold only the `application-default` token (the one client
  libraries read from a file), leave `login` to gcloud.
- If moved: is the token one per host (every Worker on dev-brian shares it,
  as today) or one per Worker, minted for its scope and dropped when the
  Worker retires? Per Worker narrows the reach of a scope the agent promised,
  which today's shared store does not.
- Workers is a `defineContext`: does it become a `defineStation` for this,
  or is that WC-14's move for PRs and Workers together?

## Comments

- 2026-09-24 — Filed from Brian's ruling q12 on the Day Rulings page: file
  follow-up tickets now for moving ST-16's key, PRs' `PRS_*` variables and the
  Workers gcloud sign-in onto CFG-05 credentials.

# LD-03 — Make the relay a chosen host, like the terminal

ID: LD-03
Status: ready-for-agent
Type: task
Created: 2026-09-09
Spec: [Launch decoupling](../spec.md)
Difficulty: XS
Model: Opus 5.5
Effort: low

## Problem

The relay is already one program with two hosts — `apps/relay/relay-core.ts`
behind the Bun host (`relay.ts`, which Fly and any container run) and the
Cloudflare Durable Object host (`worker.ts`) — and `relay-suite.ts` proves a
phone or home cannot tell them apart. What a user meets, though, is a single
built-in default on Brian's Cloudflare account
(`apps/daemon/src/phone/relay-link.ts:19`) and a README recipe per host. There
is no first-class "choose your relay" the way a context chooses `zellij` or
`tmux`: no one-command deploy per host, no local host for a LAN or a Tailscale
network, and no daemon-side check that the chosen relay answers. Two facts
also need stating: `wrangler.toml` enables Workers observability, and the
Worker host keeps every home's socket in one Durable Object. The browser page
door is dropped by LD-07.

## Outcome

A user picks a relay host — Cloudflare, Fly or a machine of their own,
including a local one — deploys it with one command, pastes one URL, and Tend
tells them it works. The shared default stays available and is documented for
what it sees.

## Acceptance criteria

- [ ] A `relay` host catalogue in `apps/relay/` naming the shipped hosts
  (Cloudflare Worker, Bun on Fly or any container, Bun local) with one deploy
  command each, all passing `relay-suite.ts`; the README lists them as a
  choice, not a recipe.
- [ ] Settings › Connections verifies a pasted relay URL (hello round trip,
  version, which doors it offers) and reports the result; the daemon logs the
  relay in use at boot (CS-01).
- [ ] The local Bun host runs with one command on a home or LAN machine and
  documents the Tailscale case.
- [ ] A privacy note in `README.md` and `apps/relay/README.md` states that the
  relay reads no door (after LD-07 drops the page door) and what Workers
  observability retains.
- [ ] Decide the default's account for launch (keep Brian's until CD, then a
  Tend-owned one) and record it here. The Worker expires unauthenticated
  sockets before launch; one Durable Object per home is a Later ticket.

## Open questions / prerequisites

Brian, 2026-09-09: "make it easier for user to bring their own … provide
cloudflare, fly.io and a local server implementations for example, just like
we do for the terminal interface." The host seam exists; this ticket is the
catalogue, the deploy commands, the verify step and the docs.

## Comments

2026-09-09 — Opened from the core stability audit; reframed the same day from
"decide the default's home" to "make the relay a chosen host".

2026-09-16 — Verify step (branch `claude/ld03-relay-verify`, beside #229's
docs): the hello now carries `version` and `doors`. The version is the
deploy's stamp on the tree's version — `<TEND_BUILD_ID>+<TEND_RELAY_BUILD>`,
the Dockerfile's build argument and `wrangler deploy --var`, both from
`git rev-parse --short HEAD` in the deploy commands — so the relay just
pushed is told from one three weeks old on the same version; unstamped, a
relay says the version alone. `doors` names `hosts`, `pipe`, and `machine`
only where a machine can both enroll and authenticate (`machineFences` and
`machineEnrollment` together; fences alone answer 503 at the enroll path).
`RELAY_DOORS` is protocol vocabulary (`relay-routes.ts`). `relay-suite.ts`
takes each host's build, doors and auth grace as literals the host test
configured, checks the hello against them, opens every door named and
knocks on every door not named; the Worker takes `TEND_RELAY_BUILD` and
`TEND_RELAY_AUTH_GRACE_MS` as variables, so under workerd the grace test
waits 100 ms, not 5 s. The daemon reads the hello through the vocabulary
alone (a build shaped and bounded like a build identity, doors from the
three words, an empty list absent), shows the facts beside the relay field
in Settings › Phone, and logs one `info` line at link-up naming the relay
URL, build and doors (CS-01). The core's injected timer already fires inside
the Durable Object, so no alarm was added.

### 2026-09-22 — spec review

Spec: **done-or-built**. Proposed status: **done** (launch-critical).
Assignment: XS · Haiku 4.5 · low effort — Only a status-line/README closing pass is left — mechanical.

Out of date:

- Every acceptance box is met in the tree though the Status: line still says ready-for-agent: apps/relay/README.md:67-90 documents the three-host catalogue (Worker, Fly, Bun-local) each with one deploy command and Tailscale guidance; apps/daemon/src/phone/relay-link.ts implements the hello-verify (RelayFacts with build+doors, logged at link-up per relay-link.ts:78); apps/relay/README.md:74 states the default is now "the Worker on the Tend account" (not Brian's personal account); README.md:269-274 and apps/relay/README.md:83-90 carry the privacy note that the relay reads no door and states what Workers observability retains. This matches the ticket's own 2026-09-16 comment describing the verify-step branch as merged.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

2026-09-23 — Brian does not trust Sonnet or Haiku with real work: reassigned from Haiku 4.5 to Opus 5.5 at the same effort.

2026-09-23 — closing pass ([closing proof](../../closing-proof-2026-09-23.md), "Closing pass 2026-09-23").

- **No code branch.**
- **Moved:** #11, "one Durable Object per home is a Later ticket" → [LD-11](11-one-durable-object-per-home.md)
  (`needs-triage (later)`).
- **Needs Brian:** #9 (AC5), whose account the default relay runs on for launch: his until CD,
  then Tend-owned, or something else. The answer is recorded here. Today `apps/relay/README.md:73`
  says "the Tend account", while `launch-priorities.md:57` says Brian's.
- **Not closable until that decision is recorded.**

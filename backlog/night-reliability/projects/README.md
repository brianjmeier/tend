# NIGHT projects

These seven charters divide the twelve canonical NIGHT tickets into one primary
owner each. Ticket IDs, paths, statuses and acceptance criteria remain in
[issues](../issues/); the charters do not create another issue tracker.

Current evidence comes from the canonical Night material imported from main
`26301a3e980b2bdddfd7bd233268c574a19d5c37`; the
[source receipt](../source-import-2026-10-07.json) pins the original bytes.
[First Night reliability](../spec.md) remains the umbrella record.

| Project | Primary tickets | Status | Concrete boundary |
| --- | --- | --- | --- |
| [NIGHT-DIAG · Startup and provider diagnostics](startup-provider-diagnostics/spec.md) | NIGHT-01, NIGHT-02, NIGHT-03 | ready-for-agent | Generic launch/MCP/provider phases and actual rest-cycle evidence |
| [NIGHT-FEED · Bounded worker feed](bounded-worker-feed/spec.md) | NIGHT-04 | ready-for-agent | Readable authored feed and truthful failed/stale observation |
| [NIGHT-DOUBLE · Double decision flow](double-decision-flow/spec.md) | NIGHT-05, NIGHT-06, NIGHT-12 | ready-for-agent | Existing user-impersonating double, attributable decision and authorized builder handoff |
| [NIGHT-RESULTS · Last night results](last-night-results/spec.md) | NIGHT-08, NIGHT-09 | ready-for-agent | Always-open result ledger and outcome labels independent of conversation inactivity |
| [NIGHT-WORKSETS · Coupled build ownership](coupled-build-ownership/spec.md) | NIGHT-07 | needs-triage | Explicit related-work set, reviewed build owner and branch |
| [NIGHT-ASKS · Ask store safety](ask-store-safety/spec.md) | NIGHT-10 | ready-for-agent | Validated atomic writes and supported human recovery preserving approval identity |
| [NIGHT-SOURCE · Dependency publication](dependency-publication/spec.md) | NIGHT-11 | needs-triage | Selected bounded dependency custody contract and clean-owner publication proof |

## Where the code lives

Day, Workers and the shared `lib/` are authored station code in
[ai-sharing `brian-setup/tend/`](https://github.com/get-theo-ai/ai-sharing/tree/main/brian-setup/tend),
under `contexts/<station>/` and `lib/`. `examples/stations/brian/` in this repo
is a sanitized copy from 2026-09-13 that has since drifted; never edit it for
NIGHT work.

Each context also tracks its own copy of the shared library at
`contexts/{backlog,day,pantry,prs,retrospective,shells,tunnels,workers}/lib`.
A change to `lib/` lands in every copy in the same commit, then `diff -rq`
against `lib/` shows only `bun-ambient.d.ts`.

| Ticket | Repository |
| --- | --- |
| NIGHT-01, NIGHT-02, NIGHT-11 | tend (`apps/cli`, `apps/daemon`, `packages/tend`, `tooling/build`) |
| NIGHT-03 | tend for lifecycle facts, ai-sharing for `lib/worker-projection.ts` and `lib/supervisor-mail.ts` |
| NIGHT-04–10, NIGHT-12 | ai-sharing |

## One owner per hotspot

These files are edited by several tickets. Only one agent holds each file at a
time; the next ticket starts from the landed result.

| File | Tickets | Order |
| --- | --- | --- |
| `contexts/day/station.ts` | 04, 05, 06, 07, 12 | 04 → 05 → 06 → 12 → 07 |
| `contexts/day/night.ts` | 05, 06, 07, 08, 12 | 05 → 06 → 08 → 12 → 07 |
| `contexts/workers/station.ts` | 06, 07, 12 | 06 → 12 → 07 |
| `lib/asks-actions.ts`, `lib/ask-answer.tsx` | 06, 10, 12 | 10 → 06 → 12 |
| `contexts/workers/view-model-rows.ts`, `tend.view.tsx` | 06, 09 | 06 → 09 |
| `contexts/day/draw.ts`, `presentation.ts` | 04, 08 | 04 → 08 |
| `contexts/workers/controller.ts` | 04, 07 | 04 → 07 |
| `apps/daemon/src/conversations/conversation-host.ts` (tend) | 01, 02, 03 | 01/02 → 03 |

Files no other ticket touches can run in parallel: NIGHT-10's first milestone,
NIGHT-08's first slice in `contexts/day/needs-you.ts`, NIGHT-01/02 and NIGHT-11.

## Sequence and coordination

1. NIGHT-04's readable/error-aware feed is the first runtime repair. NIGHT-01,
   NIGHT-02, NIGHT-03 and NIGHT-10 can progress independently.
2. NIGHT-05 traces candidate, claim, grant and send stages. NIGHT-06 supplies the
   attributable decision surface. NIGHT-12 then proves the implemented double's
   build/wait handoff; readiness alone is never the user's approval.
3. NIGHT-08 can first expose an honest raw ledger from known cohort identities.
   Its complete fresh-feed and coverage gate uses NIGHT-04 and NIGHT-05 facts;
   NIGHT-09 uses NIGHT-06's explicit outcome records.
4. NIGHT-07 and NIGHT-11 first record their unresolved contracts. Their charters
   name the later admission or publication milestone instead of treating the
   entire decision-flow or distribution projects as circular prerequisites.

Dependencies in [project-map.json](project-map.json) are exact canonical ticket
IDs. Each charter narrows those edges to its relevant milestone. Related work
is not a second primary owner.

## Shared boundaries

- A double already impersonates Brian for one Worker through its existing
  scoped user grant, mandate, issuer review and reply path. There is no new
  reviewer definition or role-identity checkpoint.
- Fable's readiness assessment is worker evidence. BUILD proceeds through an
  attributable authorized user-impersonation decision; human-only permission,
  secret and confirmation cases stay with Brian.
- The recorded Night has ten draft reports, four waiting workers and one
  program request. Four workers do not establish four total questions;
  THE-4792 alone has four. Fifteen starts establish neither fifteen active
  workers nor fifteen successes.
- Failed feed observation preserves known identities and links. Unknown
  historical dispatch stages and last-read timestamps remain unknown.
- No Night-specific core branch, arbitrary-prose interpretation or permission
  expansion belongs to these projects. Their runtime work stays with existing
  generic owners and trusted authored Day/Workers code.
- These legacy NIGHT repairs do not wait for TENDY-03's new per-session policy
  or approval of a new visual design. The
  [design canvases](../../tendy-companion/design-system-2026-10-07/README.md)
  are optional discussion references, not functional dependencies or runtime
  evidence.

The charters authorize no live intervention, installation or external action.
Implementation and proof should use explicitly owned isolated state under the
repository contract.

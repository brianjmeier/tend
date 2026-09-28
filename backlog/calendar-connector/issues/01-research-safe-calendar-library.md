ID: CAL-01
Status: ready-for-agent
Type: research
Created: 2026-09-28
Priority: alpha-follow-up
Spec: ../spec.md

# Research a solid calendar connector before building one

Day alpha is read-only by Brian's 2026-09-28 decision. The current gog v0.42.0
adapter cannot send Google's `If-Match` precondition for event update/delete or
give Day a short-lived access token without exporting the refresh-token store.
A fake conditional writer proves the transport shape, not a deployable
connector. Brian asked for a much deeper search: a maintained library may
already solve this, and if none does, the result might justify a separate
open-source mini project.

## Research outcome

- Survey maintained official and independent Google Calendar/OAuth libraries,
  CLIs and host-side adapters. Check actual source and released versions for
  `If-Match`/etag writes, 409/412 handling, PKCE, refresh-token custody,
  least-privilege scopes, bounded requests and cancellation. Do not infer a
  feature from a marketing page or a method name.
- Run small isolated, credential-free proofs against fake HTTP and fake auth
  where documentation is ambiguous. Measure dependency/build impact and test
  Bun plus Tend's remote captured-source packaging. A new package requires
  Brian's separate approval before it is added.
- Compare at least: a reviewed gog extension; an official Google auth/client
  package; a smaller independent connector; and a Day-owned built-in
  `fetch`/crypto implementation. Explain maintenance, security and portability
  costs, including how an open-source package could be separated from Day.
- Recommend one path with a concrete API and migration from read-only Day.
  Specify credential location on the hosting machine, conditional write and
  crash receipt invariants, test-calendar acceptance, and what remains a
  product decision. Keep calendar semantics out of Tend core.

## Acceptance

- [ ] A dated evidence matrix links primary source or inspected release code
  for every candidate and records real compatibility/proof results.
- [ ] The proposed connector can refuse an outside edit atomically and never
  replay a stale pending write; no read-then-unconditional-write is accepted.
- [ ] Brian reviews the recommendation, dependency request if any, and whether
  to make it a separate open-source project before implementation starts.

## Comments

2026-09-28 — Initial comparison work lives on unmerged
`codex/day-c6-conditional-spike` and
`codex/day-hybrid-current`. Installed gog v0.42.0 help has no arbitrary-header
flag. Google's resource-version guidance documents `If-Match`/412:
https://developers.google.com/workspace/calendar/api/guides/version-resources .
This is a starting point, not a conclusion that no suitable library exists.

# Generic session grants

Date: 2026-09-27

## Decision

Add two SDK verbs, `grants.mint` and `grants.revoke`, for trusted context code.
They are available through the one `Tend` handle and the one verb catalogue,
but have no direct agent-tool projection. An authored action may choose to
expose its own behavior to a granted agent; the grant verbs themselves cannot
be delegated.

The issuing context also has one SDK read, `grants.calls`. It pages the
daemon's invocation journal in admission order and includes calls under
revoked grants. The daemon derives the issuer and joins each call to its
durable grant record. Raw action inputs remain in the private journal; the
read returns a digest and outcome, enough to distinguish a daemon-observed
call from a model-supplied decision. This read is absent from user and agent
RPC tools. Calls and grant authority records remain private, durable history
across restarts and revoked epochs. Each read page and input is bounded; there
is no fixed lifetime count or document-size ceiling on past calls or grants.

Mint takes `{ sessionId, for: "user" | "session", resources, operations, epoch }` and
returns `{ id }`. The daemon derives `issuer` from the authenticated context
and verifies that the target session is owned by it. Input cannot choose an
issuer, impersonate the person, or choose another principal. Revoke takes the
grant id, or `{sessionId, epoch}` when the caller lost the mint result; closing
an epoch before mint persists a tombstone. Both forms are limited to the
issuing context. Each mint creates a fresh id;
an exact retry by the same issuer for the same session, epoch, resources and
operations returns that id, while a changed retry refuses. A revoked epoch
cannot be minted again. The authored epoch is an opaque bounded label and
does not replace the id as the authority fence.

The daemon owns grant records and resolves them at every operation that relies
on them. The grant's resource and operation values are exact opaque identifiers
owned by the caller and enforcing context. Tend core performs no interpretation
of those labels and adds no Day, worker, double, or workflow vocabulary. The
daemon also owns persistence, ownership checks, revocation, enforcement, and
the invocation journal.

`for: "session"` grants ordinary agent tools and actions. The owning context
declares these through `sessionCapabilities.forSession(session, ctx)` once in
its station configuration. Tend calls the provider on agent admission and
reconciles the returned exact scopes with daemon-owned grants. It revokes the
old owner's grants on a move. `access: "all"` makes an action eligible for
cross-context publication, but does not itself grant any session authority.
The tool menu filters by current grants; each call checks them again. The
agent keeps only its own-card draw, self-archive, own-mail read, wait, and its
own station's model catalogue (`stations.models`) and Tend's update line
(`updates.status`) as a base. A station loop
never has to provision or repair grants explicitly.

An action may declare `delegable: true` next to `access: "user"`. This is an
explicit opt-in to that action's existing behavior; it does not widen other
verbs or imply authority without a current daemon grant. The daemon checks the
grant on each call. Caller identity remains the authenticated user or agent;
answers and other records continue to identify the agent that actually acted.

An opted-in action may also name `grantResource`, a required string field in its
validated input; otherwise its resource is the exact label `@action`.
Its operation label is the exact action path
`actions.<context>.<action>`. The daemon compares that operation and the
validated resource value with one active grant issued by the agent session's
current owner. Neither `id` nor another arbitrary JSON field is guessed by
core. A granted session may reach an opted-in action in another context; that
context's trusted code uses its own handle to reach resources it owns. Direct
agent calls to the conversation `prompt`, `respond`, and transcript routes
remain closed. A revoked grant stops new action admissions; an action admitted
before revocation may finish through its trusted context handle and is
journalled under the grant that admitted it.

## Trust boundary

This provides enforcement and audit for authenticated agent credentials
against cooperative trusted context code. It does not contain an agent that
can execute arbitrary shell commands on the same machine; such an agent can
act outside Tend's authenticated procedure boundary.

## Consequences

- The generic SDK contract changes, while workflow-specific resource and
  operation meaning stays with authored code.
- Grant verbs are catalogue writes but never direct agent tools.
- The issuer-only journal read is catalogue data but never a direct user or
  agent tool.
- A tool palette is descriptive only; admission is decided from current
  daemon grant state on every call.
- Each invocation journal entry is a daemon fact, not agent-supplied state.

## Amendment 2026-09-30: reviewed grants

A grant may carry `review: "issuer"`: each call admitted under it is first
judged by the issuing station's `grantReview`, transparently to the grantee,
failing closed. See [reviewed grants](2026-09-30-reviewed-grants.md).

## Amendment 2026-09-30: `stations.models` is base reach

An agent reads its own station's cached model catalogue without a grant
(`isAgentBaseCall` in `packages/tend/src/catalogue.ts`). The procedure itself
still refuses any other station's models to an agent credential, so the
widening is the one read a session needs to choose its own model or name a
fallback; nothing crosses a station boundary. Ruling 4 of the agent-policy
build; see `docs/adr/2026-09-30-agent-policy.md`.

## Amendment 2026-10-09: `updates.status` is base reach

An agent reads Tend's update line (`updates.status`, the words the board and
Settings show) without a grant. It names no station, session or workflow and
carries nothing an agent could act on. Only the daemon on the computer that
runs the Tend app holds the line; a remote machine's daemon refuses it.

## Amendment 2026-10-15: grants and calls are compacted

"No fixed lifetime count on past calls or grants" made both stores grow without
bound. On dev-brian on 2026-10-15 they held 45,722 grant records and 14,707
call records, all read back at every boot, and most grants belonged to sessions
long gone. Both now keep a bounded history.

- **Grants.** The store compacts once its records reach twice what the last
  compaction kept, and never below 1,000. It keeps:
  - every active grant a station minted with `grants.mint`;
  - every active declared grant (epoch `declared:…`) whose session is alive in
    the station that declared it;
  - any grant a journalled call still names, active or revoked, so the
    journal can always resolve its issuer.

  It drops a declared grant that is revoked or whose session is gone; Tend
  mints those under fresh random epochs and a station may not mint under
  `declared:`, so none can come back. A revoked station-minted grant it drops
  leaves a revoked-epoch tombstone, so "a revoked epoch cannot be minted
  again" still holds. A revived session declares again.
- **Calls.** Once 256 calls sit in their own files, the journal compacts: it
  folds every call, with its answer, into one history file
  (`grant-calls.json.history`) that keeps the newest 2,000 calls fitting in
  8 MiB and every call still running, in admission order, and starts its call
  files again from zero. The calls predating the record files fold in too. A
  boot reads that file and fewer than 256 call files instead of thousands
  (2,498 on dev-brian, 13–35 s cold). Opening a larger journal compacts it at
  once. Its readers need far less than it keeps: a report attaches a session's
  last 5 calls, the grant store keeps the grants calls name, and stations page
  `grants.calls` and a station's own calls from what is kept.
  (Amended 2026-10-16.)
- **Cursors.** A `grants.calls` cursor naming a pruned call answers "unknown
  grant-call cursor", as any unknown cursor does; the reader starts again from
  the beginning of what is kept.
- **Swap.** The grant store rewrites what it keeps into a sibling directory and
  swaps it in by rename; opening over an interrupted swap finishes or discards
  it, and the record format is unchanged, so an older build still reads it.
  The journal moves its call files aside, writes the history, then removes the
  moved files; opening over an interrupted compaction finishes it when the
  history names the newest moved call and moves the files back otherwise,
  unless an older build has since made calls of its own: then it folds the
  moved files into the history. A running call reserves its longest finished
  size in the history, so finishing it never grows the history past 8 MiB. An
  older build ignores the history file and reads the calls made since; its
  grant store may then drop a grant only a folded call names, so a folded call
  whose grant is gone stays in the history but leaves its issuer's page.

This replaces "there is no fixed lifetime count or document-size ceiling on
past calls or grants" above. Each read page and input stays bounded.

## Amendment 2026-10-15: peers by shared ref

An agent lists the sessions that carry a ref it carries (`sessions.peers`) and
reads their transcripts (`sessions.transcript`) without a grant. Both are base
reach; the procedure admits only the peers `sessions.peers` lists for a ref
the caller carries (equal kind and id, archived ones included, unlisted ones
never), and no grant widens either. See
[peers by shared ref](2026-10-15-peers-by-shared-ref.md).

The same agents read the mail those sessions sent one another
(`sessions.mailAmong`), as base reach under the same rule. See
[mail among a ref](2026-10-15-mail-among-a-ref.md).

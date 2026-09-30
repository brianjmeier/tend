# Reviewed grants: the issuer judges every call before it runs

Date: 2026-09-30

Amends [generic session grants](2026-09-27-generic-session-grants.md).

## Context

A station that delegates reach to an agent session (a double answering for a
worker while the person is away) needs a check on each use of that reach,
not only on the ones the agent chooses to report. Brian's ruling: the gate is
part of the grant and transparent to the grantee. The grantee sees only that
it can make the call; each call is first reviewed, and a refusal reaches it as
the call's error with the reason, the way his pi permission checker speaks.
The review is Tend's, independent of the program running the agent, and sits
before that program's own permission system (Pi's checker, Claude Code auto
mode, Codex auto review).

## Decision

1. `grants.mint` takes an optional `review: "issuer"`. It is stored on the
   durable grant record and is part of the exact-retry comparison: the same
   epoch minted with and without review refuses as a different scope.

2. A station declares `grantReview: { review(tend, request, ctx) }` in
   `defineStation`. `request` is
   `{ grant: { id, epoch, resources, operations }, call: { sessionId,
   operation, resource, input } }`; `call.sessionId` is the caller, a session
   the issuing station owns. It answers `{ allow: true }` or
   `{ allow: false, reason }`. It runs on the issuer's current activation with
   the issuer's trusted handle.

3. The daemon runs the review inside `admitGrantedCall`, the one admission
   path for both agent SDK tools and delegated actions, after resolving the
   grant and before running the call. The review runs outside the session's
   grant order, so a reviewer may mint or revoke and a slow one does not hold
   other admissions. The grant is resolved again after the review; if it is
   no longer the grant that was reviewed, the call refuses as having no
   current grant and nothing is journaled.

4. When more than one active grant covers a call, a reviewed one wins
   resolution. A reviewed grant gates every call it covers, even beside an
   unreviewed grant (such as a `sessionCapabilities` declaration) of the same
   reach.

5. Fail closed. An issuer that is not running, declares no `grantReview`,
   throws, answers anything other than the two verdict shapes, or does not
   answer within 120 seconds refuses the call. The bound leaves room for a
   checker that reads two transcripts and makes one model call; a late answer
   is never observed.

6. The caller sees nothing about review: tool menus, descriptions and schemas
   are identical with and without it. Only a refusal speaks, as the tool
   error:

   ```
   CALL_REFUSED
   Operation: <operation>
   Reason: <reason>

   Do not retry this call or variants to route around the decision; other calls are still fine.
   ```

   and, when the review could not answer:

   ```
   CALL_REVIEW_UNAVAILABLE
   Operation: <operation>
   Diagnostics: <why>

   This is not a decision about the call: its review could not answer, so the call was refused. Say so instead of retrying variants of this call.
   ```

7. Every review is journaled beside its call. A journal entry gains an
   optional `review`: `{ verdict: "allowed" }` or
   `{ verdict: "refused" | "failed", reason }` (reason at most 2,000
   characters). An allowed call is admitted and then finishes `succeeded` or
   `unknown` as before; a refused or failed review is written `refused` in
   the same write, since the call never ran. `grants.calls` returns the
   `review` on each summary; raw inputs still never leave the daemon through
   that read.

## Reach

The review covers every door a grantee has under the grant: every
non-base agent tool and every delegated action goes through the one
admission. The agent's base reach (own-card draw, self-archive, own-mail
read, own wait) names no other session: `sessions.draw` and
`sessions.archive` take no id from an agent, and `sessions.messages` or
`sessions.await` naming another session need a grant like any other call.

The reviewer receives the raw validated input. That is the issuer's own
trusted code judging a call under its own grant; the redaction rule of
`grants.calls` is unchanged.

## Transcripts

A reviewer can read its caller's transcript through
`tend.sessions.transcript({ id: call.sessionId })`, since the issuer owns
that session. It cannot read a session another station owns: a context reads
only its own sessions. A reviewer that needs the target's transcript needs
the target's station to expose a read to it; core does not widen transcript
ownership on the strength of a resource label it does not interpret.

## Trust boundary

Unchanged from the grants ADR: this gates authenticated calls against
cooperative trusted context code. It does not contain an agent that can run
arbitrary shell commands on the same machine.

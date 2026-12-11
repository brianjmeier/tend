# Adversarial preview testing: design

Status: approved by Brian on 11 Dec 2026, with his revision applied (proof comes from
outputs, not logs). Nothing is built yet. Building waits for the preview email
sender tool.

## Why

The agent that built a change assumes it is correct. A test it runs inherits that
assumption. So the author never tests its own PR. A second agent assumes the change
is wrong, and a scenario counts only when it shows the change actually had its
effect.

## Roles

| Role | Sees | Can do | Cannot do |
| -- | -- | -- | -- |
| Builder (context) | its PR, the ticket, its own intent | file claims once, answer one dispute | see the scenarios before filing, test, judge results |
| Adversarial Tester (a fresh Tendy, not on the Builder's model) | the diff, the ticket, the claims, the preview as its seeded user | send preview email, browse the preview, call its API, run main locally on a database lease | read Cloud Run or Inngest, push, comment, fix, flip shared PostHog flags, read the Builder's conversation |
| preview-proof toolkit (code) | the oracles and the outputs | start the preview, re-read outputs, post the report, block or prove the PR | judge risk or scope |

The Builder's claims are hypotheses. Each claim names a behaviour that changed, an
input that should show it, and the output it expects. The tester reads the diff
itself and adds risks the claims leave out.

## The proof rule

A scenario is a tailored input and the output it must produce. It counts as PASS
only if all of these hold:

1. **Tailored input.** The input is built so that the changed code decides the
   output. Example: an email whose attachment and subject hit the new matching
   rule, and must land on case X rather than case Y.
2. **Bound to the scenario.** The output carries the input's nonce (subject, file
   name, case name) or an id the input's response returned. This rules out
   unrelated traffic.
3. **Not stale.** The output was created after the scenario began, on the preview
   deployed at the PR's head sha.
4. **Discriminating.** main would give a different output. The tester shows this
   by running the same input locally on main with a database lease, or argues it
   from the code when a local run cannot reproduce the input. If main gives the
   same output, the scenario proves nothing, so it is UNPROVEN.

An expected output that does not appear is a FAIL. A scenario whose effect cannot be
observed through the product is UNPROVEN, and the report carries a finding saying
the change has no visible effect to test. Neither is ever PASS.

The proof is the output, never logs. Logs are tied to the implementation. Remote
logs also need permissions the tester should not hold, so it never reads Cloud Run
or Inngest. Honeycomb `previews` (`deployment_slug = preview-pr-N`) stays as an
error sweep only. Any log reading and debugging happens locally, on a lease
(`preview-test-round`: "Don't debug on a preview").

## Who checks

The tester hands each oracle to the toolkit: the input, its nonce, the product read
that returns the output, the expected value and main's value. The toolkit performs
that read again itself, as the preview user, and compares. A UI-only output is
checked by replaying the agent-browser steps and comparing the snapshot. A pasted
output never counts by itself.

## Disagreements

The tester may dispute a claim once, with the output it saw. The Builder answers
once. Outputs beat claims. If they still disagree on whether a risk matters, the
toolkit asks Brian with `messages.ask`. The tester never changes code, and the
Builder never changes a verdict.

## The report on the PR

It is posted by the toolkit as the preview section of "How this PR was tested"
(`preview-test-round`):

- **Verdict:** PASS or FINDINGS at the head sha, with counts.
- **Scenarios:** for each one, the risk, its origin (claimed or tester-only), the
  input with its nonce, the expected output, the output it got, main's output,
  and the result.
- **Disputes:** each claim, the output, and how it ended.
- **Not run:** each with its reason.
- **Honeycomb error sweep:** the count for the slug since the deploy.

## As a Tend flow (per tend-flows-in-code)

- **Start:** the Builder calls `previewProof.request` once `required-ci` is green.
  The garden's automation can also call it when a PR asks for a round.
- **Preview:** the toolkit comments `/preview` and waits for health 200 at the head
  sha.
- **Context:** the toolkit gives the Builder `previewProof.claims` and takes its
  claims.
- **Tester:** the toolkit starts the tester with `previewProof.work`, the email
  sender tool, local leases and `previewProof.submit`.
- **Check:** the toolkit re-reads every output, sets each verdict, and handles the
  single dispute round.
- **End:** the toolkit posts the report. It calls `pr.proved testRecord` when every
  must-scenario passes. Otherwise it calls `pr.block testRecord` and mails the
  Builder the failures. A new head runs the round again. After three failing
  rounds, `step-back` takes over. The toolkit sends `/preview down`.

No brief names another role. The round count, who holds the PR and the verdicts all
live in the toolkit's store.

## Slices (tickets)

1. **The skill rule.** Add the proof rule, the UNPROVEN result and the two roles to
   `preview-test-round`, so rounds use it by hand now.
2. **Claims and oracles schema.** Define claims and oracles (input, nonce, read,
   expected value, main's value), plus the report renderer.
3. **The toolkit loop.** Build request, the preview, claims, the tester start,
   submit, re-read and verdict, the dispute round, and pr.proved or pr.block.
4. **The tester role.** Its tools: the email sender, agent-browser on the preview,
   API reads as the preview user, a local main baseline on a lease. Leave out
   Cloud Run, Inngest and push.
5. **Tests from both ends.** Work reaches the right Tendy; with nobody holding it,
   the toolkit starts one once; a scenario with the same output on main is never
   PASS; an output without the nonce is never PASS.

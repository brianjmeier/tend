ID: PROOF-02
Status: ready-for-agent
Type: feature
Created: 2026-12-11
Project: preview-proof
Spec: [Preview proof](../README.md)

# The preview-proof toolkit runs a round from request to testRecord

**Why**: See [PROOF-01](01-claims-and-oracles-are-records.md). Per tend-flows-in-code, what code can decide, code decides: no brief names another role.

**What**:

1. `previewProof.request`, called by the Builder once `required-ci` is green: the toolkit comments `/preview` and waits for health 200 at the head sha.
2. It gives the Builder `previewProof.claims` and takes its claims once.
3. It starts an Adversarial Tester ([PROOF-03](03-the-tester-role.md)) on a model other than the Builder's, with `previewProof.work` (diff, ticket, claims, preview handles) and `previewProof.submit`.
4. For each submitted oracle it performs the product read again itself, as the preview user, and sets the verdict. A pasted output never counts by itself.
5. One dispute round: the tester disputes a claim with the output it saw, and the Builder answers once. If they still disagree, the toolkit asks Brian with `messages.ask`.
6. It posts the report, then calls `pr.proved testRecord` when every must-scenario passes. Otherwise it calls `pr.block testRecord` and mails the Builder the findings. A new head runs the round again. After three failing rounds it hands over to step-back. It sends `/preview down`.

Round counts, who holds the PR and the verdicts live in the toolkit's store.

**How**: A toolkit in Brian's folder, beside review-loop, with `parts` giving each Tendy only its step's tools.

**How it is proved**: [PROOF-04](04-a-round-is-tested-from-both-ends.md).

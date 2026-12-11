# Preview proof

A pull request is tested on its preview by two agents: the Builder gives the
context and a fresh Adversarial Tester tries to break the change. A scenario
counts only by an output that main would not give. The design was approved by
Brian on 11 Dec 2026: [design](design.md). The
manual form of the rule is in his `preview-test-round` skill (ai-sharing
d6354e5fd4).

| Ticket | Type | Status |
| --- | --- | --- |
| [PROOF-01 — Claims and oracles are records, and the report is drawn from them](issues/01-claims-and-oracles-are-records.md) | feature | ready-for-agent |
| [PROOF-02 — The preview-proof toolkit runs a round from request to testRecord](issues/02-the-toolkit-runs-a-round.md) | feature | ready-for-agent |
| [PROOF-03 — The Adversarial Tester holds the tools to break a change and no more](issues/03-the-tester-role.md) | feature | ready-for-agent |
| [PROOF-04 — A round is tested from both ends](issues/04-a-round-is-tested-from-both-ends.md) | task | ready-for-agent |

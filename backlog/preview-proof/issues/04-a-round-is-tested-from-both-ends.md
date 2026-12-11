ID: PROOF-04
Status: ready-for-agent
Type: task
Created: 2026-12-11
Project: preview-proof
Spec: [Preview proof](../README.md)

# A round is tested from both ends

**Why**: tend-flows-in-code, checklist item 5.

**What**:

- A request reaches the Tendy that holds the PR. With nobody holding it, the toolkit starts one, once.
- The next round goes straight to the same Builder and a new tester.
- No brief or result carries a Tendy id or a role name.
- An oracle whose output equals main's is UNPROVEN, never PASS. An output without its nonce, or created before the scenario began, is never PASS.
- A dispute ends after one answer or with an ask to Brian, never in a loop.
- A FAIL or an UNPROVEN must-scenario blocks the PR, and three failing rounds hand over to step-back.

**How**: Tests on the toolkit with a fake garden and a fake preview read.

**How it is proved**: These tests pass, and each fails when its rule is removed.

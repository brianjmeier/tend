ID: PROOF-01
Status: ready-for-agent
Type: feature
Created: 2026-12-11
Project: preview-proof
Spec: [Preview proof](../README.md)

# Claims and oracles are records, and the report is drawn from them

**Why**: Brian, 11 Dec: "There should not be a single agent that built the thing. There should be two agents: one agent that provides the context of what is being built and we want to test, and the other agent that criticizes and doubles down on what risks does that hold." And: "I would expect us to be able to come up with a tailored input that we expect a certain output, and if we get that output, then it means that whatever happened in the middle is correct." He approved the design that day: the toolkit checks the proof, and the Builder gives the context.

**What**:

- A claim is one changed behaviour, an input that should show it, and the output the Builder expects.
- An oracle is an input with its nonce, the product read that returns the output, the expected output, and main's output, with how main's output was found: a local run on a lease, or an argument from the code.
- A verdict is PASS, FINDING, UNPROVEN or NOT RUN, with its reason.
- The report is drawn from these records alone: the verdict at the head sha with counts; for each scenario its risk, whether it was claimed or found by the tester, the input, the expected output, the output it got and main's output; the disputes; what was not run and why. It is the preview section of "How this PR was tested".

**How**: A schema and a renderer in the toolkit, with no Tendy in it.

**How it is proved**: The renderer turns records into the report, and refuses a PASS whose main output equals its output or whose output lacks its nonce.

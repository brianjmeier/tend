ID: PROOF-03
Status: ready-for-agent
Type: feature
Created: 2026-12-11
Project: preview-proof
Spec: [Preview proof](../README.md)

# The Adversarial Tester holds the tools to break a change and no more

**Why**: See [PROOF-01](01-claims-and-oracles-are-records.md). Brian, 11 Dec: "We should not be accessing cloud run logs or ingest logs on the preview. Honeycomb is probably fine ... if we wanna check logs and stuff, it's easier to test locally."

**What**: A role that assumes the change is wrong. It reads the diff and the ticket itself and lists risks, including ones the claims leave out. It designs a tailored input per risk, with a nonce in every input.

- It holds: the preview email sender, agent-browser on the preview as the seeded user, API reads as that user, a local database lease to run the same input on main, and Honeycomb `previews` for the error sweep only.
- It does not hold: Cloud Run or Inngest reads, push, PR comments, edits to the code, shared PostHog flags, or the Builder's conversation.
- A failure is reproduced locally, never debugged on the preview.

**How**: A role in Brian's folder. Its skill is `preview-test-round`'s "Context and an adversarial tester".

**How it is proved**: A started tester's tool list holds none of the excluded tools.

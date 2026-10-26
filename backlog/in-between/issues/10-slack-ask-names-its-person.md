ID: IB-10
Status: needs-triage
Type: task
Created: 2026-10-25
Spec: [Between now and Tendy](https://claude.ai/artifact/9a8ViZGAEidmXMds6XpjLR)

# A Slack ask names its person and is answered from the thread

**Why**: An ask to Slack records only a channel and a thread (`lib/asks.ts:13`), and only the person can answer it, by pasting the reply on the row (`lib/asks-actions.ts:161,318`). So the station cannot tell whether the reviewer answered, and the nudger has nothing to count from.

**What**: A Slack ask names the person asked (their Slack id). A message from that person in the thread after the ask answers it, with their words as the answer; for a review ask, a review from them on GitHub after the ask answers it too. The herald records one ask per named reviewer when it posts.

**How**: Add the person to the slack `Party` and its decoder (`lib/asks.ts:13,105`). The station that holds the ask reads the thread through IB-01 on its tick and settles the ask through the record's existing `delivered` path. The review case reads the PRs store. Code decides both; no model.

**Ref**: `examples/stations/brian/lib/asks.ts`, `asks-actions.ts:161-185,318`; TP-01

**Now**: Brian stops pasting Slack replies on rows.

**Toward Tendy**: Every scarf's Slack asks close themselves, and Attend shows only the ones still open.

## Comments

---
name: fireflies
description: Fetch and analyze Fireflies meeting transcripts, summaries, and action items. Use when you need recent meeting context, transcript search, meeting decisions, or post-meeting action extraction.
allowed-tools: bash read
---

# Fireflies

Use the repo-local `ff` wrapper for Fireflies GraphQL access.

Important:
- `ff` is not installed as a global PATH command in this setup.
- Do not run plain `ff ...`.
- Always invoke the repo-local wrapper path shown below.

## Commands

```bash
../../../tools/ff recent 10
../../../tools/ff get <transcript-id>
../../../tools/ff search "keyword" 10
../../../tools/ff actions <transcript-id>
```

## What each command does

- `recent` — returns recent transcripts with title, date, participants, short summary, and action items
- `get` — returns the full transcript, sentence list, summary, and action items for one meeting
- `search` — searches transcripts by keyword
- `actions` — returns only the action items and short summary for one meeting

## Patterns

### Post-meeting action item extraction
1. Run `../../../tools/ff recent 10`
2. Pick the relevant transcript ID
3. Run `../../../tools/ff actions <id>`
4. Summarize owners, deadlines, and open follow-ups clearly

### Decision / discussion search
1. Run `../../../tools/ff search "keyword" 10`
2. If needed, open the best match with `../../../tools/ff get <id>`
3. Summarize the decision, rationale, and unresolved questions

### Full transcript review
1. Run `../../../tools/ff get <id>`
2. Start with the short summary and action items
3. Use the transcript text and sentence list for exact quotes or speaker attribution

## Notes

- Auth comes from `FIREFLIES_TOKEN` or the local secret file in `brian-setup/claude-code/secrets/fireflies-token`
- Output is JSON so it is easy to pipe into `jq` or summarize directly
- The wrapper lives at `brian-setup/pi/tools/ff`; skill examples use a relative path from this skill file

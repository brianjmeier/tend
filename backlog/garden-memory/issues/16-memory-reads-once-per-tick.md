ID: MEM-16
Status: needs-triage
Type: improvement
Created: 2026-12-04
Project: Garden memory
Spec: [Garden memory](../spec.md)

# Memory's reads for code and boards are cheap

**Why**: the `memory.near` source redoes the whole cross-machine read for every garden that shows it, every 60 s; Reviewers runs a full `memory.recall` for each pull it picks a guardian for and reads only `byGarden`, so every agent's recall also carries a field it does not need.

**What**: one gathered read shared across gardens per tick, and a count read (or a published source) for code, leaving recall's answer to agents.

**How it is proved**: a test counting far reads per tick with several gardens shown; Reviewers' pick reads the count.

**Ref**: the simplify pass of 4 Dec on `claude/garden-memory` (efficiency 5 and 7, altitude 10).

## Comments

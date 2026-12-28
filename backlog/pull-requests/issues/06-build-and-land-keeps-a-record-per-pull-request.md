ID: PULL-6
Status: done
Landed: fc6a71754d
Type: bug
Created: 2026-12-24
Project: pull-requests
Reports: 1d789ef72ef46e976ab45e5210ebaa0820a9ef25fb48528f2938b82ebadbc901, 039cdcea85ccaaa4d5ac1038f6a269600ef98afeb767b99b129aaba275ce8239, 0534a439c3b46b5f86865172ab8a6a3897f7d15f55e9ffd91f5a8b742b14c19c

# Build and land keeps a record for each pull request, and every review reaches its Builder

**Why**: Build and land kept one record for each Tendy. Once a Tendy's first
pull request had landed, its next one was refused for good. A full graph
left out the open changes that had waited longest and did not say they were
open. A review posted while the Builder handed in a newer head was dropped,
and nobody was told.

**What**:

- Each pull request has its own record, so one Tendy can have several in.
- When a graph is full, the open change that has waited longest stays, and
  the graph's name says how many open ones are left out.
- A review of a head that was replaced meanwhile reaches the Builder once,
  naming the head it read.

**How to verify**:

- A Tendy whose first pull request landed puts in its next one.
- A graph with more changes than it holds draws, and counts the open ones it
  leaves out.
- Findings posted on the head before the newest reach the Builder once.

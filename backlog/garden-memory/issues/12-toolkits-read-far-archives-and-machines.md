ID: MEM-12
Status: needs-triage
Type: improvement
Created: 2026-12-04
Project: Garden memory
Spec: [Garden memory](../spec.md)

# Toolkits read far archived Tendies and the linked machines

**Why**: memory keeps its own ledger of which garden an ended Tendy rose into (`rose` marks, written in an ended hook that can fail) and its own list of machines ever seen, with its own forget rule. Core already has both: far listings carry `ArchivedLine` with `parent` and `machine` (`packages/protocol/src/tendies.ts:134`), but `tend.archived()` gives only local entries, and the linked machines are daemon-only. MEM-07 is the gap this leaves.

**What**: `tend.archived()` includes far archived lines, and toolkits read the linked machines. Memory then walks archived parents and asks every linked machine; the marks and the machine list go, and MEM-07 closes.

**How it is proved**: memory's tests for ends that run together and for a machine with no live Tendy pass with the marks and the list removed; MEM-07's case passes.

**Ref**: the simplify pass of 4 Dec on `claude/garden-memory` (altitude 5).

## Comments

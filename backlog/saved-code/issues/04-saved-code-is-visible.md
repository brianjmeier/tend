ID: SC-04
Status: needs-triage
Type: task
Created: 2026-10-23
Spec: [Saved code as a Tend primitive](https://claude.ai/artifact/4GZwthmYkcHAUCfBLxcUE1)

# Brian sees what a session saved, who saved it and when

**Why**: The status board's renderer was invisible: it lived in a transcript entry. The only way to see the herald's monitors from outside was reading `monitors.json` on disk.

**What**: The session card carries a chip when the session has saved code (`2 saved`, names in the title). Opening it shows a page per record: name, kind, revision, saved at, sha and the source. It is a read of SC-02's store. Nothing is drawn on the session's board unless the session asks.

**How**: The same route as the monitors chip: a node-free fact list in the draw, folded into one chip. The page reuses the file viewer.

**Ref**: `examples/stations/brian/stations/workers/monitors/monitor-facts.ts`, `docs/worker-monitors.md` "UI" (`monitorsChip`)

**Now**: One chip and a read-only page.

**Toward Tendy**: The tile Tendy shows when it offers to lock something.

## Comments

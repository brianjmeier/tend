ID: PLUG-15
Status: ready-for-agent
Type: improvement
Created: 2026-12-02
Project: toolkit-plugins
Spec: [Sharing toolkits as plugins](../plan.md)

# A roster entry names its program as a person reads it

**Why**: A toolkit gets only a program's key (`runsOn.program`, for example `claude-code`). The name a person reads ("Claude Code", or the entry's own name when two of a kind are listed on one machine) is resolved by `shownNameOf` in `packages/programs/src/entries.ts` and reaches only the app. Upkeep's report tag therefore reads "runs claude-code with sonnet-5".

**What**: The roster's `runsOn` carries the shown name beside the key, for every caller.

**How**: The daemon resolves it once, where it fills the roster; a reading written before this reads the key as the name, the way a row's `reference` does. Upkeep then keeps the shown name in a filing's facts.

**How it is proved**: A test through `garden`: two programs of one kind on one machine read by their entries' names, one alone by the program's own name; an older reading decodes with the key.

- 2 Dec, 23:25 (FD-R507): filed, not built.

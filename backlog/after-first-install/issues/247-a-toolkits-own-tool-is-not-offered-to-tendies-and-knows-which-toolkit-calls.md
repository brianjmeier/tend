ID: AFTER-247
Status: ready-for-agent
Type: improvement
Created: 2026-12-02
Project: upkeep
Spec: [After the first install](../spec.md)

# A toolkit's own tool is not offered to Tendies, and a tool knows which toolkit calls it

**Why**: A tool that only a toolkit's own code calls across machines (`upkeep.here`) is still handed to every Tendy that holds the toolkit, with words in every prompt, and it cannot tell its own toolkit from any other that calls it: a tool declaration has no such field (`packages/tend/src/tool.ts`) and the toolkit caller carries no toolkit id (`packages/tend/src/ports.ts`). Found by the cold review of Upkeep's first slice.

**What**: A tool can be declared for its own toolkit only: never offered to a Tendy or the page, and answered only when its own toolkit calls.

**How**: A closed field on the tool declaration (lean: `offered: "tendies" | "itsToolkit"`, required), honoured where role and base tools are gathered and by `tend.call` and `tend.onMachine`; the toolkit caller names its toolkit. Upkeep's `here` then drops its one-line warning.

**How it is proved**: A test through `garden`: the tool is absent from a Tendy's tools and from the words it is handed; another toolkit's call is refused in words; the toolkit's own call across two machines is answered.

- 2 Dec, 23:25 (FD-R507): filed, not built.

ID: PLUG-43
Status: ready-for-agent
Type: feature
Created: 2026-12-09
Project: toolkit-plugins
Blocked by: PLUG-40, PLUG-41, PLUG-42
Spec: [Toolkits, roles and flows](../flows-spec.md), "Your folder keeps up with Tend"

# A copy changed by hand is brought up by Home, never offered Update

**Why**: Ruled 9 Dec (items 4 and 5, and answer 1): updating is code, and a copy the person changed keeps its edit; its update is done by an agent with the person. Brian: "an agent that's aware of the changes … a new button there on the board component so you can ask an agent to explain more and guide you through decisions". Asked Home or a Builder: "Yes, Home".

**What exists**: PLUG-07 refuses to replace a copy whose hash no longer matches its line, and PLUG-40 refuses to adopt a copy that already has one, so today a merged copy has no way to move its line. PLUG-41's Ask Home and PLUG-42's behind line and Update.

**What is added**:

- **No Update for an edited copy.** A copy whose files no longer hash to its lock line is never offered Update, whether behind or refused: Ask Home is its only press, and its line says the copy holds the person's own edits.
- **Home brings the edit across with the person.** It reads what changed in the source through `plugins.look`'s update. When that is real work it starts a Builder in the person's folder. The person sees the result before anything moves.
- **A new press, `bring-up`**, on the Plugins toolkit: given a line's name and the new revision, it draws a sheet naming the files as they stand, and the person's press writes the line with that revision, a `version` from it, and the files' hash as they stand. Home or the Builder proposes it; only the person's press writes it.

**How it is proved**: Plain `bun test`s, each under 2 s, on a scratch folder and source: an edited copy that is behind shows Ask Home and no Update, and its line says it holds edits; `bring-up` proposed and pressed moves the line so PLUG-07 calls the copy unchanged and PLUG-42 no longer calls it behind; an unchanged copy still shows Update. Not proved by tests: Home's turn itself.

**Ref**: `apps/daemon/src/plugins/index.ts`, `apps/daemon/src/plugins/toolkit.ts`, PLUG-07, PLUG-40, PLUG-41, PLUG-42.

import { browserRendererIO, createRendererRoot } from "../../packages/renderer/src/platform/renderer-io"

import "../../packages/kit/src/design-system.css"
import { Markdown } from "../../packages/renderer/src/chat/chat-markdown"

/* The long result and narrow label reproduce the screenshot's layout. */
const text = [
  "| Round | Result |",
  "| --- | --- |",
  "| 1 (Astra) | Measured reality: current seam 359.87s at 1M; naive prototypes 4.6–5s but different contract |",
  "| 2 (Astra) | Contract-matched prototype 4.979s; caching proven unsafe (revocation leaves stale rows); keep the point-read path |",
  "| 3 (prover) | BLOCKED — contract fidelity divergences (UUID spellings, error shapes, empty-input) |",
  "| 4 (builder + prover) | Split verdict: real-adapter bulk path security-equivalent (zero divergences across ~232K positions, byte-identical streams) but >120s at 1M. Fast path blocked ×2 — the helper view leaks 2M doc/owner pairs to a zero-scope user, and descriptors diverge on 401 positions. Lifecycle all-pass (revocation live, no persistent cache). Honest timing ~75s |",
].join("\n")

createRendererRoot(document.getElementById("root")!, browserRendererIO()).render(
  <div className="mx-auto flex max-w-[800px] flex-col gap-8">
    <div data-case="desk" className="w-[700px] max-w-full"><Markdown text={text} /></div>
    <div data-case="phone" className="w-[320px] max-w-full"><Markdown text={text} /></div>
  </div>,
)

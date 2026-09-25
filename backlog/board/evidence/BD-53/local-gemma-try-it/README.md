# BD-53 real agent try-it on local Ollama

This is a **real Pi model turn**, not the acceptance suite's scripted
`fake-pi`. Pi 0.85.1 ran `gemma4:latest` (an already-installed 8B Ollama
model with tool support) through `http://127.0.0.1:11434/v1`. Its
[provider configuration](models.json) lived under a scratch `/private/tmp` root; Pi ran
with offline startup and telemetry disabled. No paid Claude route or
project API key was used. Tend 0.0.1-alpha.46 ran from this checkout with
a scratch state, context and Zellij socket. The installed Tend state under
`~/.config/tend/` was not opened.

The person created an empty `plan` board at revision 1 and asked for a
sequence diagram of an agent's `board.patch`, the daemon's validation and
commit, and the person's screen update. The observable [transcript](transcript.txt)
retains the agent's tool calls, results and replies, omitting its private
thinking. Early turns failed: it tried to execute the skill name, hit a
scratch launcher that pointed at `bun --cli` rather than the source CLI,
then sent malformed JSON and a source with literal `\\n` characters. The
scratch launcher alone was changed to call this checkout's
`apps/cli/src/cli-entry.ts`; the malformed shape was cleared by the
person. All failures remain in the transcript.

On the final turn, the agent called
`actions.board-live.boardMermaid` with a `sequenceDiagram` source containing
real line breaks. Tend answered `kept: "diagram"` at revision 4. The agent
then called `board.read` on `plan` and described its answer in prose,
without a Mermaid fence. The daemon's [board readback](board.json) holds
one `mermaid` shape, `patchflow`, at 40,40, sized 640×400, with its source
byte for byte. Its [agent-facing image](agent-image.png) comes from the
daemon's `board.read as: "image"` and shows the expected labelled
placeholder. The exact source from that readback also reached `drawn` in
the production [Chromium canvas harness](canvas-dark.png), with Agent,
Daemon and Person screen visible and no page error. That screenshot is
the renderer harness, rather than a capture of the live daemon's app UI.

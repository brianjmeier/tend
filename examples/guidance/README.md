# Optional authored preferences

Tend supplies one general `tend` skill to every agent session. It explains how
to collaborate through Tend's MCP and discover the operations available to
that session. The sources here are optional examples of personal preferences;
they do not replace that guidance or grant additional authority.

- `pairing.ts` — preferences for engineering discussion and visual work.
- `authoring.ts` — preferences for writing or changing stations and examples.
- `workflow.ts` — preferences for dividing work across sessions.

Copy a source into your station and select it with `pi({ guidance: { source } })`.
Edit your copy to match your process. `pi()` includes only Tend's general
guidance, while `pi({ guidance: false })` omits authored preferences and keeps
Tend's guidance.

```ts
import { pi } from 'tend/agents'
import preferences from './pairing'

const agent = pi({ guidance: { source: preferences } })
```

An authored source needs a unique name and description in its frontmatter. It
should refer to capabilities through the MCP catalogue, since available
operations vary by session. Use an imported source string so the station can
run on its declared machine. `guidance.test.ts` checks the examples' format,
that Tend's general guidance is always present, and that these preferences do
not grant authority.

`sessions.agentInfo` reports the guidance prepared for a running conversation.
This confirms what Tend supplied, not whether the agent followed it.

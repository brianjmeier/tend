# User-owned Pi guidance

Copy `pairing.ts` into your context directory when you want your own preferences.
Edit that copy and select it in your ordinary context source:

```ts
import { pi } from 'tend/agents'
import pairing from './pairing'

const agent = pi({ guidance: { source: pairing } })
// Use agent in your existing local({ terminal, agent }) or ssh({...}) declaration.
```

`pi()` supplies the shipped pairing default. `pi({ guidance: false })` omits
Tend's pairing preferences while retaining its capability reference. These choices
do not disable your other Pi skills or change any context tool permissions.
For a fuller starting point, the editable default source is
`packages/tend/src/agent-guidance.ts`; `tend/agents` also exports
`TEND_PAIRING_SKILL` and `TEND_BOARD_SKILL` as source strings. Copy source only
when you want to own it; generated files are not configuration.

Use an imported source string, not a machine-local file path, so the same context
can be transferred to its declared remote machine. The source needs ordinary
skill frontmatter with a nonempty name and description. Invalid selections refuse
before spawning. Each conversation retains its prepared bytes across rest/revive;
later edits affect new launches. Your context decides how to handle existing work.

Inspect `sessions.agentInfo` for Pi's registered `skill:*` commands and `sourceInfo`.
This shows the actual source selected for that process. It does not prove the model
has read or followed the instructions. The opt-in no-prompt integration check is:

```sh
bun run tooling/verification/live-pi-guidance.ts --pi /absolute/path/to/pi
```

An absolute executable still receives explicit selected skill paths. A direct
custom `pi(...).command({sessionFile})` call requires prepared files; ordinary
context conversation spawning supplies them. Terminal `pi` through Tend's shim
keeps the shipped defaults; ordinary non-Tend Pi remains unchanged.

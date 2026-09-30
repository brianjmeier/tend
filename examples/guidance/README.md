# User-owned Pi guidance

Three preference sources live here, one per kind of work; each is an
ordinary selectable source and none is mandatory:

- `pairing.ts` — discussing engineering changes on the board (SS-05).
- `authoring.ts` — writing or changing a station, view or example (CA-04).
- `workflow.ts` — splitting work across sessions (WF-05).

Copy the one you want into your station directory when you want your own
preferences. Edit that copy and select it in your ordinary station source:

```ts
import { pi } from 'tend/agents'
import pairing from './pairing' // or './authoring', './workflow', or your own

const agent = pi({ guidance: { source: pairing } })
// Use agent in your existing local({ terminal, agent }) or ssh({...}) declaration.
```

`pi()` supplies the shipped pairing default. `pi({ guidance: false })` omits
Tend's pairing preferences while retaining its capability reference. These choices
do not disable your other Pi skills or change any station tool permissions.
One selection holds one source; to combine preferences, copy the sentences you
want into a single source of your own. `guidance.test.ts` is the proof that each
shipped source validates, supplies exactly the capability reference plus itself,
and grants no tool or workflow verb — copy it beside your own source if you like.
For a fuller starting point, the editable default source is
`packages/tend/src/agent-guidance.ts`; `tend/agents` also exports
`TEND_PAIRING_SKILL` and `TEND_BOARD_SKILL` as source strings. Copy source only
when you want to own it; generated files are not configuration.

These are optional instructions for an ordinary authorized worker, not Tend
workflow policy. `authoring.ts` teaches an interview, source and Git inspection,
recoverable edits, and honest verification. `workflow.ts` discusses moving a
session or creating separate child sessions only after the user chooses that way
of working. Copy and change the source to match your own process; the shipped
pairing style is not a prerequisite for building stations.

Use an imported source string, not a machine-local file path, so the same station
can be transferred to its declared remote machine. The source needs ordinary
skill frontmatter with a nonempty name and description. Invalid selections refuse
before spawning. Each conversation retains its prepared bytes across rest/revive;
later edits affect new launches. Your station decides how to handle existing work.

Inspect `sessions.agentInfo` for Pi's registered `skill:*` commands and `sourceInfo`.
This shows the actual source selected for that process. It does not prove the model
has read or followed the instructions. The session's command picker (`/`) prints
the same fact as one line — which skills this process registered from Tend's
launch files, or honestly that none are — and refreshes it after `/reload`.
The opt-in no-prompt integration check is:

```sh
bun run tooling/verification/live-pi-guidance.ts --pi /absolute/path/to/pi
```

An absolute executable still receives explicit selected skill paths. A direct
custom `pi(...).command({sessionFile})` call requires prepared files; ordinary
station conversation spawning supplies them. Terminal `pi` through Tend's shim
keeps the shipped defaults; ordinary non-Tend Pi remains unchanged.

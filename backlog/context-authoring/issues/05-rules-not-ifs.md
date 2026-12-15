# CA-05 — A context's sections are born or refuse in their own words

ID: CA-05
Status: wontfix
Created: 2026-09-20
Project: context-authoring
Type: task
Priority: unprioritized
Blocked by: none
Spec: [Easier context authoring](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Difficulty: S
Model: Opus 5.5
Effort: medium

## Problem

`packages/tend/src/context-config.ts` refuses a config through ~26
`if (…) speakably("…")` pairs spread over `defineContext` and five
`expect*Section` helpers. The helpers are named for the mechanism
(`expectLoopSection`), return nothing, and `defineContext` freezes the input it
was handed rather than the parts it admitted. A reader asking "what is a loop?"
reads a checker, not a loop.

A first draft of this ticket proposed a generic interpreter — `Rule = { holds,
reason }`, `Section = { expect(value, where) }`, a `Record<key, Section>` table
walked by a loop. Brian refused it: the walker "has no semantics; we want
semantics in our objects and functions." An adversarial review (2026-09-20)
then showed it could not work as written either: six pinned sentences carry
the value (`got ${JSON.stringify(every)}`, `The action name "${name}"`, `Only
one action can be primary — got "a", "b"`, the `validateInputSchema` message,
every `does not know the key "x"`), so `reason: string` fails; the walker turns
`defineContext(undefined)` into a `TypeError`; and the tests pin exactly one
refusal order (`commands` before the generic unknown-key sentence) — the `if`s
were never the smell, the missing names were.

## Outcome

Each section is a domain object that is born or refuses its own malformation
in its own sentence, and returns what it admitted. `defineContext` composes
births. No `Rule`, no `Section`, no `expect(value, where)`.

```ts
const loopOf = <R, C>(declared: unknown): LoopSection<R, C> => {
  if (!isNonNullObject(declared)) speakably("loop must be an object: { every, run }.")
  refuseUnknownKeys(declared, LOOP_KEYS, "loop")
  parseEvery(declared.every)
  if (typeof declared.run !== "function") speakably("loop needs its run(tend, ctx) closure.")
  return declared as LoopSection<R, C>
}

const actionNamed = <R, C>(name: string, declared: unknown): ActionSection<R, C>
  // today's expectActionSection body, returning the action

const actionsOf = <R, C>(declared: unknown): Record<string, ActionSection<R, C>> => {
  if (!isNonNullObject(declared)) speakably("actions must be an object of named actions.")
  const actions = Object.fromEntries(
    Object.entries(declared).map(([name, action]) => [name, actionNamed<R, C>(name, action)]),
  )
  const primaries = Object.entries(actions)
    .filter(([, action]) => action.primary === true)
    .map(([name]) => `"${name}"`)
  if (primaries.length > 1) speakably(`Only one action can be primary — got ${primaries.join(", ")}.`)
  return actions
}

const identityOf = (config: Record<string, unknown>): ContextIdentity
  // the commands migration sentence, unknown keys, id, title, icon, machine

const absentOr = <T>(declared: unknown, born: (declared: unknown) => T): T | undefined =>
  declared === undefined ? undefined : born(declared)

export const defineContext = <R = unknown, C = unknown>(
  config: ContextConfig<R, C>,
): ContextConfig<R, C> => {
  if (!isNonNullObject(config)) speakably("defineContext needs a configuration object.")
  const identity = identityOf(config)
  const inbox = absentOr(config.inbox, inboxOf)
  const loop = absentOr(config.loop, loopOf<R, C>)
  const actions = absentOr(config.actions, actionsOf<R, C>)
  const arrival = absentOr(config.arrival, arrivalOf<R, C>)
  const sessionLifecycle = absentOr(config.sessionLifecycle, sessionLifecycleOf<R, C>)
  return Object.freeze({ ...identity, inbox, loop, actions, arrival, sessionLifecycle })
}
```

Returning the born parts is the honest step: the config *is* what was
admitted. `index.test.ts` 548 (`toBeUndefined`) and 638 (`.toBe(inbox)`)
both survive it; absent sections must stay absent, not `undefined`-valued
keys (spread only the present ones, or strip `undefined` once).

Compile-time completeness is one line, not a table:
`const CONFIG_KEYS = [...] as const satisfies readonly (keyof ContextConfig)[]`
plus a `Record<keyof ContextConfig, true>` sentinel — a new `ContextConfig`
key without a birth fails to compile.

The tool decoder is a separate question. `decodeTendToolInput`'s three
`if (name === …)` (`catalogue.ts`) are the one place a per-case datum is
honest: `expect?: (decoded) => void` on the `TendToolDefinition` entry, read
by the loop `procedures.ts:452` already runs. `decodeToolNode`'s ten
path-string sentences (`action-schema.ts`) already have their mechanism —
`schema.description` is preferred as the refusal — but moving them onto the
nodes changes the served JSON Schema (descriptions reach agents). That needs
Brian's ruling: byte-identical wire, or descriptions on the wire. Until ruled,
leave the ladders.

## Acceptance criteria

- [ ] `context-config.ts` has `loopOf`, `actionNamed`, `actionsOf`,
  `arrivalOf`, `sessionLifecycleOf`, `identityOf` (names may improve; each is
  named for what it births, not for checking), each returning the typed
  section it admitted; `defineContext` is the composition above and returns
  the born parts.
- [ ] Every sentence in `packages/tend/src/index.test.ts`'s `defineContext`
  and `machines` blocks is byte-identical; the pinned order (`commands`
  before the generic unknown-key refusal) holds. The one order that may move
  is inbox-before-machine (nothing pins it) — say so in the commit.
- [ ] `CONFIG_KEYS` is typed against `keyof ContextConfig` so a new key
  without a birth fails `check-types`.
- [ ] `decodeTendToolInput` has no `if (name === …)`; the three validators
  are `expect` on their catalogue entries; served schemas unchanged
  (`tendToolInputSchema` output compared before/after).
- [ ] Daemon sites that are genuinely data-on-the-case become `Record` reads
  with zero text change: `session-host.ts` 1199–1205 and 1275 (the four
  participles, nested ternaries twice — one `Record<SessionRemovalReason |
  "restore", string>` serves both), `conversation-pages.ts` 369–372 (one
  placeholder per control field), `session-boards.ts` 166 (why-not clause per
  key). Left as `if`s because they depend on input, not on a name:
  `remote-routing.ts` deadlines (fix its nested ternary with a small
  `forwardDeadlineFor(name, input)`), `pi-extension.ts`, `session-boards.ts`
  903, `connection-state.ts` (already an exhaustive switch).
- [ ] Report lines before/after honestly; this ticket does not promise fewer.
- [ ] Verification: `bun test packages/tend`, `apps/daemon/src/{contexts,
  transport,sessions,machines}`, `bun run check-types`, `check-deps`.

## Implementation guidance

- Think like Hernán Wilkinson: an object is a model of the domain; it refuses
  to be born malformed, in its own words; names say what the thing *is*
  (`loopOf`, `actionNamed`), not what mechanism it is (`expect`, `Section`,
  `Rule`); a generic `expect(value, where)` is the "no semantics" smell.
  Drive it with the existing tests one birth at a time.
- House rules: no explanatory comments, no nested ternaries, no `continue`,
  booleans named as questions, null objects over `??`/`?.` chains.
- Do not widen accepted input or change any sentence; the `WeakSet` machine
  brand (2026-09-20) and `isContextId` in `wire-vocabulary` are what
  `identityOf` calls. `parseEvery` stays a function (the daemon calls it).
- One commit per step: births in `context-config.ts`; `decodeTendToolInput
  .expect`; each daemon table.

## Comments

- 2026-09-20 — filed from the three-pass `/simplify` over the SDK (the passes
  split `index.ts` into `handle`/`catalogue`/`machines`/`context-config`/
  `refusals` and left the `if` ladders as the next shape to remove). First
  draft (a `Rule`/`Section` interpreter) refused by Brian — "has no
  semantics" — and by Fable's adversarial review; rewritten to births that
  return what they admit. Open ruling for Brian: may the tool decoder's
  bespoke sentences become node `description`s (descriptions reach agents on
  the wire), or must the served schema stay byte-identical?

### 2026-09-22 — spec review

Spec: **complete**. Proposed status: **ready-for-agent**.
Ranked **#65 (P2)** in the 2026-09-22 prioritization.
Assignment: S · Sonnet 5 · medium effort — Bounded, well-specified refactor in one file with pinned tests and an exact target code sketch already provided; low ambiguity despite touching many call sites, so sonnet not opus. The needs-triage label looks stale — recommend promoting to ready-for-agent.

Definition gaps:

- No gap in the core refactor; the ticket explicitly leaves the decodeToolNode wire-format sub-question unresolved pending Brian and says to 'leave the ladders' for it — that's correctly scoped, not a defect.

Needs Brian:

- Whether decodeToolNode's refusal sentences may move onto node descriptions (changing the served wire JSON Schema) or must stay byte-identical — ticket already flags this and instructs 'until ruled, leave the ladders,' so it does not block the rest of the ticket.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

2026-09-23 — Brian does not trust Sonnet or Haiku with real work: reassigned from Sonnet 5 to Opus 5.5 at the same effort.

2026-09-23 — There is no Inbox on main, and Brian removed the concept from the backlog. The config's `inbox` key in the sample above (and `index.test.ts`'s inbox assertions) is residue queued for deletion. Leave it out of the rewritten shape. See [IR-01](../../inbox-revisit/issues/01-a-place-for-what-needs-you.md).

2026-09-23 — closing pass (ST-11 on `claude/close-gaps-stations`, not merged yet). When that branch
merges, this ticket's references move:
- The `if` ladders and `CONFIG_KEYS` live in `packages/tend/src/station-admission.ts`, not
  `context-config.ts`. `context-config.ts` keeps only the types and `defineStation`.
- The quoted sentence becomes "defineStation needs a configuration object.", and the missing
  id/title refusals say "station".
- AC3 (`CONFIG_KEYS` typed against the config's keys) is already done there: the key lists are
  checked with `satisfies Record<keyof …, true>`.

Rewrite the paths and quotes above against that tree when this ticket is picked up.
[ST-25](../../stations/issues/25-load-path-speaks-station.md) carries the remaining "context"
sentences on the load path.

> *This was generated by AI during triage.*

### 15 December 2026 — The [Gardens rebuild](../../gardens/rebuild.md) removed the code this refactor targeted

The November rebuild removed the station configuration and admission code, the tool catalogue and the daemon files listed above (`fb9453929`). [ST-11](../../stations/issues/11-define-context-one-screen.md) split the old declaration from its checks; this follow-up was not a requirement to restore them.

Today `defineRole` and `defineToolkit` build frozen declarations from the parts they accept. For example, `listensOf` returns listeners or names the field at fault. Presses and tool calls use `readToolInput` with the declared schema, not a switch on tool names. The SDK still checks nested fields in `decodeToolNode`. No change to the descriptions sent to agents is needed to retire this ticket.

93 SDK tests passed, including frozen declarations, exact refusals, unknown-key precedence and absent optional fields.

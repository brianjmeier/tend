# Authoring station rules

A rule is a named check, a refusal reason and one expression over its subject
plus the caller's input. `wait` marks a hold that can clear without a press.
In PRs the subject is `PullRequest` and the input is the reader's login:

```ts
import { rule, wait } from "./lib/rules-engine"
import type { PullRequest } from "./memory"

const isMine = rule<PullRequest>("isMine", "theirs", (pr, me) => pr.gh.author === me)
const isProviderUp = wait<PullRequest>("isProviderUp", "provider wall — reviews paused", (pr) => pr.providerWallUntil <= (pr.readAt ?? Infinity))
```

Helpers hold derived values and may use local statements and branches. The
analyzer follows resolved calls, including imported helpers. PRs' `doesOweFix`
uses the named predicate `owesFix(pr, me)`. Reads cover reachable branches;
arrays end a path (`gh.threads`), and the second parameter appears as `input`.

Facts come onto the subject through injected IO. PRs' store supplies
`providerWallUntil`; the lane runtime supplies `readAt`. For ledger facts,
pass the evaluation into obligations: Backlog's `START_OWED` receives the spec
evaluation and suspends on `specNotOwed` while spec is outstanding or assigned,
unless Start was pressed. Supply the assignment IDs it waits on, as PRs'
self-review suspension does.

Decisions are rows and checks. `engineFor<F>()` supplies `check`, `wait`,
`refuse`, narrowing `guard`, ordered `branch` rows and `otherwise`. `show`
returns the selected value, matched row and passed-over evidence; `gate`
returns open or held with every check's evidence. Row values are data or calls
to named helpers. PRs' `LIFE` checks for a resting row with a bad gate;
`HEADLINES` chooses the reviewed-here headline. Pantry's `failedReason`
derives its failed row's wording. Views render the selected value and evidence.

`rules.reads.ts` is generated. After editing checks or helpers, run from the
repository root with your station directory:

```sh
bun run station-rules write examples/stations/brian/stations/prs
bun run check-station-rules
bun run station-rules reads examples/stations/brian/stations/prs
bun run station-rules reading examples/stations/brian/stations/prs gh.promoteFrom
```

`write` generates `READS`; `check-station-rules` keeps it fresh. `reads` prints
analyzed reads and problems, including reads mapped through view adapters.
`reading` queries intersecting paths in the committed file. `gh.promoteFrom`
finds `doesOweFix`, `gaveUpOnMineRefused`, `isFixable`, `isLeftToYou` and
`isNotPromoting`.

Each lint finding names a file and line. “Rule …
must be one expression over its subject” means a block body or extra
statements: move derived work into a named helper. “Must not contain if/switch statements” includes inline
callbacks: express the predicate directly, extract a derived helper, or move
a decision into table rows.
The closure-level if/switch refusal is a shape rule; helpers may branch by design.

“Cannot see what … reads” means an unresolved call receives subject data, or
the predicate cannot be resolved. Supply a declared helper or statically known
rule array; bring external results onto the subject. “Rule name must be a
string literal” means a computed name: use a literal, including factory inputs.

“Must not call …” names a clock or random source (`Date`, `new Date`,
`Date.now`, `performance.now`, `Math.random`, `crypto.randomUUID`). “Must not
read …” names an environment read (`process.env`, `Bun.env`,
`globalThis.process.env`, `import.meta.env`). Inject these facts when building
the subject, including facts helpers need. Deterministic `Date.parse` and
`Date.UTC` are accepted. “Rule … must not read mutable module-level binding …”
means the binding is not deeply immutable. Functions declared as functions or
arrows, primitives, `as const` literals, recursively readonly literal types and
frozen literals are accepted. Maps, sets, weak collections, mutable arrays and
mutable object properties are refused, as are closures produced at module load
and regular expressions with `g` or `y` flags. Let the store own shared state
and supply its value on the subject.

“Row … value must not contain conditional expressions”, “if statements”,
“switch statements” or “value-picking &&/||/??” means a row chooses values.
Put decisions in rows/checks and derived wording in a named helper, as Pantry
does. Boolean data is accepted. Returned row-value closures follow this rule.

“Missing/stale rules.reads.ts” means run `write`. “Rule … has different
closure-root reads” means different checks share a name: rename them. A
forwarded check may share its original name and reads. “No station sources”
means correct the directory or injected source input.

“… appears …; station code reaches decisions through the rules engine” names
a decision outside the engine (`.holds`, `SITUATIONS.find`, `?? SITUATIONS[`,
`selectSnapshot`, `evaluateSnapshot`) or misplaced plate/press presentation.
Add rows/checks. Keep plate decisions in `view.ts`, plate/press registries in
`view-presentation.ts`, and consume their values in `.tsx`.

PRs' `explain` takes `{ pr }` and shows lane checks with read values,
owed/assigned/satisfied work, receipts, and matched/passed-over row evidence,
including life and headline rows. `wouldOpen` lists minimal sets of at most
two declared switch changes or presses that start owed work, with the checks
and obligations they change. It evaluates copies. Only moves intersecting
failing-check reads are tried; a lane held solely by nothing owed has no
failing check to drive that search.

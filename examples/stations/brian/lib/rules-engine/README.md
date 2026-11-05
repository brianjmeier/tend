# Authoring station rules

A rule is a plain pure TypeScript function with a name and a reason for a
failed check. Its predicate is one expression over its subject and the caller's
input. `rule` refuses work; `wait` holds work while a condition can clear.
In Fixers and Reviewers the subject is `PullRequest` and the input is the reader's login:

```ts
import { rule, wait } from "./lib/rules-engine"
import type { PullRequest } from "./memory"

const isMine = rule<PullRequest>("isMine", "theirs", (pr, me) => pr.gh.author === me)
const isProviderUp = wait<PullRequest>("isProviderUp", "provider wall — reviews paused", (pr) => pr.providerWallUntil <= (pr.readAt ?? Infinity))
```

Named helpers derive values and may use local statements and branches. The
purity lint follows resolved calls, including imported helpers.
The closure-level if/switch refusal is a shape rule; helpers may branch by design.

A press may skip a restriction. The lane layer declares that once with
`skipOnPress(check)` or `pressSkip(subjectOf)` for an adapted subject. Snapshot
evaluation applies the declaration; explain marks the check `skipped: "press"`.
The engine only knows a skip predicate and its reason. Keep a press inside a
predicate when it is part of the meaning, as in a request for another review
or a handover without an existing worker.

Facts come onto the subject through injected IO. The Fixers and Reviewers store supplies
`providerWallUntil`; the lane runtime supplies `readAt`. For ledger facts,
pass the evaluation into obligations: Backlog's `START_OWED` receives the spec
evaluation and suspends on `specNotOwed` while spec is outstanding or assigned,
unless Start was pressed. Supply the assignment IDs it waits on, as Fixers'
self-review suspension does.

Obligation rows define events, identities and reasons for owed work. Fixers'
`FIX_ROWS` selects conflicts, failing CI, change requests, awaiting threads,
dequeue events and promotions, then converts each event into an obligation.
`owesFix` and the parent wait ask whether a row has events without constructing
identities. Review admission asks whether a review is wanted; review debt uses
the assignment's frozen cutoff. Keep those questions separate. Backlog derives
spec debt from its source and ledger and passes that evaluation to Start.

Decisions are rows and checks. `engineFor<F>()` supplies `check`, `wait`,
`refuse`, narrowing `guard`, ordered `branch` rows and `otherwise`. `show`
returns the selected value, matched row and passed-over evidence; `gate`
returns open or held with every check's evidence. Row values are data or calls
to named helpers. Views render the selected value and evidence.

After editing checks or helpers, run the station gate from the repository root:

```sh
bun run check-station-rules
```

Reads come from execution. `trace(fn, subject, input)` returns the result and
reads that execution made; `traceRule` also records a declared skip and only
runs the predicate when needed. Object paths are recorded as they are read;
array evidence includes its length, and a two-parameter predicate records the
caller input. Frozen subjects and aliases retain their behavior. Writes throw,
and opaque values such as Date or Map are recorded as leaves. No generated
read file or authoring language is needed.

Each lint finding names a file and line. "Rule … must be one expression over its subject"
means a block body or extra statements: move derived work into a named helper.
"Must not contain if/switch statements" includes inline callbacks and block
IIFEs. Express the predicate directly, extract a helper, or add table rows.

"Cannot see what … reads" means a call or predicate cannot be resolved for
purity checking. Supply a declared helper or statically known rule array;
bring external results onto the subject. "Rule name must be a string literal"
means a computed name: use a literal, including factory inputs.

"Must not call …" names a clock or random source. "Must not read …" names an
environment read. Inject these facts when building the subject. Deterministic
`Date.parse` and `Date.UTC` are accepted. "Rule … must not read mutable module-level binding …"
means the binding is not deeply immutable. Functions, primitives, `as const`
literals, recursively readonly literal types and frozen literals are accepted.
Mutable collections and objects, unresolved module-load closures and regular
expressions with `g` or `y` flags are refused. Let the store own shared state
and supply its value on the subject.

"Row … value must not contain conditional expressions", "if statements",
"switch statements" or "value-picking &&/||/??" means a row chooses values.
Put decisions in rows/checks and derived wording in a named helper. Boolean
data is accepted. Returned row-value closures follow this rule.

"No station sources" means correct the directory or injected source input.
"… station code reaches decisions through the rules engine" names a decision
outside the engine or misplaced plate/press presentation. Add rows/checks.
Keep plate decisions in `view.ts`, registries in `view-presentation.ts`, and
consume their values in `.tsx`.

Fixers' and Reviewers' `explain` takes `{ pr }` and shows traced lane checks, owed/assigned/satisfied
work, receipts, and matched/passed-over row evidence. Reads describe the actual
lane subject or row facts, including any adapter roots. `wouldOpen` searches
state-changing move sequences up to the required depth, including moves that
only enable a later move and lanes held solely by nothing owed. It skips
unchanged states and sequences covered by an opening already found. It never
prunes by read relevance. Fixers and Reviewers supply depth 2 for switch changes and presses;
the result lists opening moves and the checks and obligations they change.

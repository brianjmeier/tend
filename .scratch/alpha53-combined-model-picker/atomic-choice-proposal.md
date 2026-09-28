# Atomic cross-program model choice — proposal

The current SDK has `sessions.programs({id})`, which lists program availability,
and `sessions.agentInfo({id})`, which returns the *current* program's model
palette. `sessions.configure({id, setting: "program", value: programId})` and
`sessions.configure({id, setting: "model", value: modelValue})` are separate
authorized writes. The second cannot be safely chained to the first: the
program switch may commit while the model configure is refused or lost.

Proposed extensions to the existing catalogued operations:

1. Extend `sessions.agentInfo({id, program?})` under its existing session
   read scope. Omitted `program` retains the current behavior. With a
   target program, return only that program's authored model catalog or a
   same-program live-session catalog, marked with its source program,
   exact model setting values, optional rates, and catalog freshness /
   revision. If neither safe source exists, return an explicit unavailable
   catalog; the read never launches a child or changes the recorded
   program. A caller must not infer target models from another program's
   palette.
2. Extend the existing *single* `sessions.configure` gesture for
   `setting: "program"` with an optional
   `targetModel: {value: string, catalogRevision?: string}` carrying the
   exact target model setting value. This remains one invocation and
   one authorization, following the existing one-gesture/one-answer rule.
   The daemon resolves the target from the owning context's program catalog,
   checks its model value and any supplied revision, applies the model to the provisional
   target child, and waits for acceptance before the guarded record swap. A
   missing, stale, or refused model leaves the source record and child intact;
   no committed target program runs with a different model. The source's
   existing model and other program-specific settings are not carried.
3. Retain ordinary `configure({setting: "model", value})` for a model choice
   within the current program. Program browsing remains a read. The app
   enables direct model rows on another program tab only when the catalog is
   selectable and the atomic configure contract is implemented. The
   interim UI leaves those tabs read-only instead of committing a program
   first and risking a different model.

The daemon, protocol, client, SDK declaration, and generated tool/app
projections would need the same change and tests for caller scope, stale
catalogs, provisional failure, switch races, retries, and resting revival.
This is a proposal; this branch does not change the SDK or daemon.

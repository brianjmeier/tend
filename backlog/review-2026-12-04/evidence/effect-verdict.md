# Effect: all in, or prune (judge: the session lead)

He asked, 4 Dec: "Is effect useful for us? I would go all in on effect and https://foldkit.dev or prune it." Two prototypes were built, each in its own worktree, and an advocate for each side argued from both:

- [Effect 4: the runtime and the cross-machine link ported](effect-prototype-effect4.md)
- [Prune: Effect removed](effect-prototype-prune.md)
- [The case for all in](effect-debate-for.md), [the case for pruning](effect-debate-prune.md)

## Foldkit

Out, on facts: its views are typed builders, not React, so it cannot host the OpenUI React renderer he ruled the render layer is ("The ui layer is always openui"); `Runtime.embed` puts a Foldkit island inside React one way only; and its own maintainers no longer recommend starting on Foldkit 0.x. Effect is judged for the daemon alone.

## What the evidence says

| | Effect 4 (the link) | Prune |
| --- | --- | --- |
| Code | 1,010 → 1,030 lines (881 + a 149-line adapter) | 10 files, +122 / −268 |
| Hand-written coordination | 68 → 19 lines, 71 lines of Effect primitives in their place | unchanged (no link rewrite was tried) |
| Tests | all pass unedited; ~2.5× test CPU; one link-heavy compose test 1 in 12 flaky after, 0 in 12 before | all 536 composing tests pass unedited; scope tests 2–3× faster |
| Size | effect 3 → 4 | 39 MB of dependencies and 6.9% of the compiled daemon gone |
| Found | the lost path never let its outgoing side go; a synchronous throw in a served call was not an answer | `own` on a drained layer now says so instead of an Effect crash |
| Hidden cost | a microtask scheduler must be supplied, or 25 of 61 link tests fail; fiber maps swallow defects unless wrapped; `Effect.promise` hands its signal only to callbacks that declare one; check-runtime knows 3.x names only | the option to grow into Effect's queues and schedules |

## Verdict: prune

1. **The size test fails.** The one owner ported came out no shorter. What it gained is cleanup and cancellation by structure, and the prune side shows the same shape in plain TypeScript: a session is `scope.child`, stop is closing it, liveness is one mailbox loop on the world's timers.
2. **"Indefinite partial adoption is not an acceptable end state", and partial is where Effect has ended twice.** The old app reached 35 Effect files and stayed partial; the rebuild kept one. All in is 8 to 10 slices of the link's size, all of them his to fund, before the gate can ban raw AbortControllers. Pruning reaches the end state in one change that is already built and green.
3. **Agents build here.** "The dumb model could mess up … so we provide tools that abstract that from it": a second programming model, with a scheduler seam that breaks silently between majors and defects a fiber map swallows, is a cost every Builder pays, and his roles and toolkits could never share it. Plain primitives in `apps/daemon/src/scope` can be used anywhere.
4. **What is given up is an option, not a feature.** Typed failure was never used: every stop already came through `Effect.promise`, so every failure was a defect.

So: land the prune (its AGENTS.md and `rebuild.md` lines, check-runtime keeping rules A, B and D), answer REV-02 with a plain `serially()` and keyed single flight in `apps/daemon/src/scope`, and file what the Effect port found as bugs of its own.

## What would reverse it

The prune side named its own test, and it is the next step after landing: port the link's session lifecycle to `scope.child` and a mailbox loop in plain TypeScript. If that cannot pass the 61 link tests unchanged and close the lost path within about the Effect port's 19 hand-written coordination lines, all in on Effect 4 is the better road, and the Effect prototype is its first slice.

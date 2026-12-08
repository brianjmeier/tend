ID: OWN-04
Status: wontfix
Status was: needs-triage
Type: task
Created: 2026-11-20
Spec: [Your own toolkits](../spec.md), built by [the plan](../plan.md)

# A toolkit hands each Tendy its part, and no role names another

**Why**: The review loop that ships today is spread over two stock roles' files, the Builder imports the Reviewer's words, and the Reviewer is briefed with the Builder's name. Brian ruled on 21 November that the loop is his and not the stock Builder's, and on 22 November how a kept way of working is shaped: "The Reviewer does not message the Builder, it does not even know there's one", and "A builder that will not have a reviewer (totally possible) should not be told to call that tool or have it."

**What**: A toolkit declares parts: tools, listeners and words for one Tendy. Its code hands a part to a Tendy one level below the Tendy it acts as, so only that Tendy is listed those tools. A tool may be open, declared once with its words and input and filled by a part, so the Reviewer calls `review.work` and `review.post` the same whether a loop or a pull request handed it the work. A Tendy's own call sets the code off; the code may act as the Tendy that started the loop, which may change the role of a Tendy one level down. A part names the call it owes; a turn that ends without it is reminded once, and trouble after that is a question raised on the nearest Tendy, with no parent woken. A check refuses a role's file that imports another role's.

**How**: Seven blocks in the plan: HAND-1 to HAND-4 in the SDK and the daemon, then LOOP-1 (the loop itself, in the example folder, with the stock Builder, Fixer and Reviewer losing every trace of it), LOOP-2 (the pull-request side of the Reviewer's two tools, in the `pr` toolkit) and LOOP-3 (the check).

**Ref**: `packages/tend/src/toolkit.ts:51`, `packages/tend/src/admission.ts:45`, `apps/daemon/src/runtime/index.ts:341`, `apps/daemon/src/tendies/index.ts:327`, `roles/builder/index.ts:106`, `roles/reviewer/index.ts:17`. Needs OWN-02.

## Comments

- 2026-11-22: rewritten. It was "a flow is one table of rows", turned into listeners a garden's root carries. Brian: "Can't is just be a toolkit? ... Trying to not add an unnecessary concept here", and then the inverted caller. His words are in the spec under "Ruled on 22 November".
- 2026-11-23: HAND-1 to HAND-4 are built: a toolkit hands a part to a Tendy inside its garden and takes it back, a parent changes that Tendy's role, a part fills an open tool, and a part names a call its Tendy owes. A Tendy that ends two turns without the owed call is reminded once and then the question is raised as its own, by code. The Builder's own reminder to its Reviewer stays until LOOP-1. What each block left open and how it was built is in the plan under each block.
- 2026-11-23: LOOP-1 to LOOP-3 are built, reviewed by an agent that did not build them, fixed, and on `main`: the review loop is a toolkit in `tests/own` that hands, the same Reviewer reviews a pull request, and a check keeps roles apart. It landed after Tend Gardens 0.1.2 was published without it; the next install needs the loop in Brian's folder first, by the five steps under LOOP-1 in the plan.
- 2026-12-06: wontfix. Brian ruled that handing, parts, open tools and the hander identity are removed: a role picks a toolkit's tools directly, the toolkit's store records the job, and its tools check that record. A Tendy that goes idle without a result is reminded once and then its starter is told, by the daemon, not by a part that owes a call. [Remove handing](../remove-handing.md) built it; the rule that keeps roles apart (LOOP-3) stays.

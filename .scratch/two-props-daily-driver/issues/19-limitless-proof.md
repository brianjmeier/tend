# 19 — Prove "truly limitless": three outside-world scenarios on the installed contexts

Status: open
Owner: unclaimed (Fable subagent)
Chartered: 2026-08-02, by Brian's daily-use instruction, same day the view
library went live at 0.1.7.

## Why this ticket exists

Ticket 17 was chartered from three concrete examples; ticket 18 answered with
the general machine — `tend.view.tsx`, `tend/ui`, `setPresentation({ data })`
uncapped. The machine is installed and running. What has never been done is to
walk the original examples *through* it and see whether they come out the other
side whole. Brian's instruction (2026-08-02, verbatim):

> let's test having the examples I listed before on my contexts: If there's a
> planner context that triggers a planning session everytime a ticket is
> assigned to you on linear, the project grouping on linear should be
> transferable to Tend visually gruping the sessions. In the reviewers or
> babysitters contexts, if there are stacked prs, that should also be visually
> clear on the list of sessions. If a PR has CI issues, same, etc etc. I want a
> Fable subagent to look for gaps with this and make sure we have this level of
> flexibility on the contexts configuration so the ui is trully limitless.

## The standing constraint (Brian, ticket 17, verbatim — still the law)

> This suggests you are thinking of an interface that couples to the examples I
> gave. That should not be the case. The context just allows the user to render
> whatever and the Tend SDK provides the primities.

A gap found here is a **machinery** gap — something a context author cannot
express through the library — never a missing integration. "Tend should know
about Linear/stacks/CI" is not a finding; "a view cannot X" is.

## The three scenarios

1. **Outside-world grouping (the planner).** A context knows a grouping Tend
   does not (Linear projects over its sessions). The region must show the
   sessions visually grouped by it, group names and order the context's own.
2. **Stacked PRs (reviewers / babysitters).** A dependency *relationship
   between sessions* — PR B stacks on PR A — must be visually legible in the
   list: which stack a session belongs to, and its position in it.
3. **CI state (reviewers / babysitters).** Per-session outside-world *urgency* —
   a red check must be visible at a glance and read as urgent, not decoration.

## What resolving this ticket means

- **Per scenario, a real proof**: a compiling `tend.context.ts` +
  `tend.view.tsx` pair that expresses it through the shipped surface, gates
  green. Scenarios 2 and 3 belong on the contexts Brian actually runs
  (`~/.config/tend/contexts/pr-babysitters`, `reviewers`) — end state is views
  *installed there*, proven live against the running daemon. Scenario 1 has no
  installed planner; it lands as a repo example with an honestly-labeled
  simulated feed (do not build a Linear integration — the ticket tests the UI's
  reach, not a product).
- **A gap ledger**, each entry classed:
  - **(a) expressible today** — proven by the code above; say where it strains.
  - **(b) small mechanical gap** — fixed inline with tests, listed for Brian's
    veto (additive only; no reshaping of the library's public surface).
  - **(c) design-shaping gap** — *not built*; a written proposal with the exact
    seam it would touch. Brian decides.
- `## Answer` here, `Status: resolved`, one Decisions-so-far entry on the map.

## Probes the audit must at least touch

Not a cap — a floor. What does a view actually receive, and is it enough?
Grouping/ordering liberty over sessions; joining published `data` to sessions
by id; whether a *relationship* between sessions can be drawn (nesting,
indent, connective chrome); whether data-driven urgency can reach the places
built-in urgency reaches (card affect, region attention, the window's
attention dot) or stops at the region's edge; actions from custom UI (with
arguments?); what happens to a view when its data and sessions disagree;
update latency along the whole poll → `setPresentation` → render path;
authoring ergonomics in `~/.config/tend` (do the vendored types cover
everything the proofs needed?).

## Answer

(unwritten)

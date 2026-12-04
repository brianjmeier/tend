ID: PLUG-23
Status: in-review
Status was: doing
Type: feature
Created: 2026-12-02
Project: toolkit-plugins
Spec: [Sharing toolkits as plugins](../plan.md)

# Closed sets are unions of literals, and a Tendy's code is checked against them

**Why**

The owner, 2 Dec: "typesafety for things we can control. Comparing
against "success" should have failed if the type was a union of
literals instead of string. We should do that all across so we avoid
other isntances of this." A Fixer's listener compared a pull
request's CI to a word Tend never answers and stalled it for two
hours.

**What**

Where Tend controls a closed set, its type is a union of literals in
what tools take and answer, across the toolkits, the SDK, the
protocol and the roles. Code a Tendy writes against Tend, a
listener's source first, is checked against those types when it is
written and refused in the checker's own words.

**How**

Planned read-only first: `tend-worktrees/typed-answers-PLAN.md`
(how answers are typed today, what can check a listener's source,
the inventory of strings that are closed sets, the slices).

**How it is proved**

The first slice refuses the listener that compares `pr.view`'s CI to
"success".

- 2 Dec, 19:39 (FD-R477): his ruling; a planner started.
- 2 Dec, 19:46 (FD-R478): planned in eight slices; the plan's six questions taken by the lead; a builder on slices S0 and S1.
- 2 Dec, 21:10 (FD-R488): slice 1 read independently, one blocking finding and ten smaller, fix round sent; held off main until he says go, since it stops his own toolkits loading until they declare their answers.

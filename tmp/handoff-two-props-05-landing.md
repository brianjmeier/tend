# Handoff → ticket 05, the landing restructure

From: ticket 04 ("Say it: README, code strings, docs"), resolved 2026-07-31.
Worktree `/Users/brianmeier/dev/tend-wt-canvas`, branch
`claude/two-props-daily-driver`. Never push.

## Where things stand

04 shipped in `c27e30e4`: the product now says what it is everywhere a reader
or an agent meets it *except the landing page*. That is 05's whole job — and
the landing is the one surface that currently leads with prop 2 (hero "Agents
work. You glance.", board vignette, §01 "A board your agents write on"), so it
is the loudest remaining contradiction of the new order.

Read, in order: `.scratch/two-props-daily-driver/issues/05-landing-restructure.md`
(the spec, authoritative — it lists the false claims with line numbers),
`issues/01-landing-lead.md` (Brian's resolved layout decision), then
`.scratch/two-props-daily-driver/map.md`. Ticket 04's `## Answer` has every key
string verbatim; don't re-derive them.

## The vocabulary 04 established — keep the landing consistent with it

The framing, in the words the repo now uses:

> Tend is a UI for the workflows its user writes: contexts hold the sessions
> they control, sessions move between them, and the work stays visible and
> takeable. It is also the surface where the agents inside those sessions and
> the person watching them see each other. Tend renders the workflow; it never
> defines one.

Rules that fell out of writing it, worth holding on the landing too:

- **Order is load-bearing.** Prop 1 first, every time. The tie-off sentence the
  README and `core-direction.md` both use: *the first is what makes Tend worth
  opening every day; the second is what makes it worth looking at.*
- **Doctrine in the same breath.** Never state prop 1 without the renders/never-
  defines clause nearby. The README's concrete form: "What counts as a worker, a
  review, or a pull request is your code's business — Tend core has never heard
  of them."
- **Person.** Outward-facing copy is second person ("the workflows **you**
  write"); agent- and doc-facing strings are third ("its user writes"). The
  landing is outward-facing — use *you*.
- **Prop 1's concrete nouns**, in the order they were chosen: contexts hold the
  sessions they control → sessions move between them → the work stays visible,
  takeable, and there when you come back. Ticket 05 asks for a session
  *moving*, which the page shows nowhere today; that middle noun is the gap.
- **Prop 2's nouns**: a status in their own hand, a stamp when they need you, a
  board they draw on when a sentence isn't enough. Kept, later in the page.
- **Words to avoid**: "prop 1 / prop 2" as user-facing jargon (the README says
  "the first proposition" / "the second" in status prose only), and any noun
  that would make a workflow a Tend concept.
- The board's voices count is now **three** (machine prints, agent handwrites,
  user types) — `design-qa.md` records it. The landing's §01 is titled "two
  voices" in a comment; if that section survives the restructure, the count in
  any user-visible copy has to be three or unstated.

## Open questions for Brian (04 raised them, decided nothing)

1. **Monorepo-root `description`.** Ticket 04 listed the root `package.json`
   among the description fields, but that file is `michiadas`, not Tend. Written
   as: *"Personal monorepo — tend (a UI for the workflows you write, and the
   surface your agents write back on), biome, pi, registro, sonora,
   localspend."* Brian may prefer it name only Tend, or stay absent.
2. **Hardcoded counts in the README status** ("814 Bun tests and 97 Rust
   tests") — verified true today, stale next week. Kept because they are the
   sharpest possible answer to the "intentionally empty" claim they replaced.
3. **`design-qa.md`'s 2026-07-16 revision line** kept its own wording (the
   quotes around "voices" were narrowed rather than rewritten) and a dated
   2026-07-31 revision adds the third voice below it. If Brian would rather the
   original line read as it was decided, revert the narrowing only.

## Notes for 05 specifically

- Ticket 04 touched `tend/site/package.json` (a description field, in its spec)
  and nothing else under `tend/site/`. `index.html`, `wip-page.js`, and the
  meta tags are untouched and entirely yours.
- `tend/site` has its own suite (`bun test` in that directory, the middleware
  tests). The root gates still apply from `tend/`: `bun test`,
  `bun run check-types`.
- The landing's own copy is the best voice reference in the repo — plain, warm,
  concrete, short sentences. 04's prose was written to sit beside it.

# Brief: every station, and how Tendy fits each

Written 2026-10-25 for the session that thinks this through. Brian's words:

> On a last parallel front I want you to think about all the stations we have and how Tendy fits there. I said Tendy is an agent... that might not always make sense for things like Tunnels and Pantry. Maybe yes, maybe not, keep it flexible and adapt the plan with this.

## What is on record

- The Tendy page (https://claude.ai/artifact/7hEnngQsEPRGB1uY6MMXGc, "Tendy wears scarves"): a station becomes a scarf Tendy or a sprout wears (skill, board template, tools and grants); Tendy never does work (Q1); a sprout is one session wearing one scarf doing one bounded piece of work (Q8); one board per sprout plus Tendy's board (Q9); each scarf ships a `status.tsx` that Tendy's board hosts as a region ("What the board is made of" on the desk page https://claude.ai/artifact/Fx1c36E6mfVkH8FYrBrxb7). That picture was drawn with Workers, PRs and Backlog in mind.
- Brian (25 Oct): there will never be a Tendy migration; small steps on today's Tend; Tendy is an aesthetic change at the end. The in-between phase is being specced in parallel (`backlog/tendy-path/in-between-brief.md`); saved code is being built (`backlog/saved-code/`).
- The budget lesson (`backlog/agent-spend/issues/`): no agent-to-agent mail as coordination; monitors and state.

## What you do

1. **Inventory every station** under `examples/stations/brian/stations/` (and any in `apps/` or `packages/boards` that count as a station: read `docs/architecture.md`, `backlog/concepts.md`, `backlog/stations/`). For each: what it holds (sessions? a service? a view over state?), who acts in it (an agent, Brian, station code, a timer), what its board shows, what its presses are, whether it has a Lead, what state it writes, and which machine it runs on. Verify in code with file:line; read each station's README and `tend.station.ts`.

2. **Sort them honestly.** Propose categories and say which station falls where, with the test that decides it. Likely shapes, but find the real ones: a *scarf* (an agent role a sprout wears: PR fixer, PR reviewer, worker, backlog speccer, Upkeep keeper and builders); a *service* Tendy watches but no agent wears (Pantry's databases and leases, Tunnels, Shells, Platform/machines); a *view* over state with no actor (Retrospective, Projects as a filter); a *keeper* with its own loop that is an agent but not something Tendy puts on (Upkeep). For a service: what Tendy shows (a status region fed by station facts), what it may press on Brian's word, and what it must never do. For each category: does "Tendy is an agent" hold, hold partly (Tendy reads and reports, a sprout acts only when asked), or not at all (code only, Tendy only draws it)?

3. **Adapt the plan.** Say what changes on the Tendy page's "What a station was, what a scarf is" section and in the desk's board regions (which stations become scarves, which become regions only, which become presses, which stay as they are with no Tendy involvement). Name the tickets under `backlog/tendy-path/issues/` that need a line changed and propose the exact line. Keep it flexible: where you are unsure, give the two readings and a question for Brian with an id (SM-Q1…).

4. **Deliver** an Artifact page (HTML, both themes, phone width, no legends, match the Tendy page's style): the inventory table, the categories with their deciding test, per-station verdict with the file:line evidence, the plan changes, a short debate on the one or two stations that could go either way (Upkeep, Pantry), your recommendation marked as yours, and the questions. Write the same content as `backlog/tendy-path/station-map.md` (markdown) so it is in the repo. Do not commit, push, install, change code, or touch ~/.config/tend/. Vocabulary: scarf, never hat; sprout; kit. Read-only on the devbox (`ssh dev-brian`) if you need live station lists.

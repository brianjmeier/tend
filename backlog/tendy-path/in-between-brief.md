# Brief: the in-between phase, before any Tendy

Written 2026-10-25 for the session that specs this. Brian's words:

> In parallel I would like you to work on the in-between phase we are going to build before Tendy to make the herald, the lead and the Slack nudger possible without the Tendy migration. There will never be a Tendy migration, we will make small steps towards it and Tendy will just be an aesthetic change we make at last.

So: three capabilities, built on today's Tend (stations, Workers, PRs, monitors, asks, boards), each a small step that is also a step toward the Tendy design, with no big-bang rewrite ever. Tendy is the skin at the end.

## The three capabilities

1. **The herald.** On 22 Oct a Worker session (sleek-kite, $0.86) watched three Linear projects' PRs with one monitor and asked reviewers on Slack when a PR was ready (open, not draft, base main, required-ci green, mergeable, head SHA not yet announced), with Brian's words rules (one post per alert, `:pr-alert:`, thanks for merges, one heading per project, named reviewers, never Alan or Tiago, read the channel before posting, send nothing if nothing survives; re-review only when a human review predates the last push). Ticket TP-10 says: make this a PRs station flow, predicate in code, words from a rules file, a session only to write the words. Read `backlog/tendy-path/issues/10-reviewer-asks-are-a-prs-flow.md`, and on dev-brian (`ssh dev-brian`, read-only) `~/.local/state/tend/workers/handoffs/document-identity/brief-herald.md`, `herald-notes.md`, `herald-threads.md`, and the monitor source the herald saved under `/tmp/herald/check3.ts` if it still exists.

2. **The lead, as an attention manager.** Brian's angle from 21 Oct: the Lead stops being an overview-and-presser that hides details and becomes something "closer to an inbox manager, an attention manager. Way simpler": it keeps the list of what Brian should attend, in order, and opens the right conversation; it never coordinates by messaging agents. Rulings since: an ask exists only if recorded (TP-01); the roster carries activity signals (TP-02); Brian answers in the real conversation, never through a relay; no Lead-to-Lead mail; Project Leads are a filter on the queue plus a record, not a session. Read `docs/adr/2026-10-15-the-lead.md`, `examples/stations/brian/lib/lead.ts`, `backlog/agent-spend/issues/` (SPEND-01..11, the 21 Oct budget-out), the asks program on main (grep `asks` under `apps/daemon/src` and `examples/stations/brian/stations/workers`), and the Tendy page's Attend region (https://claude.ai/artifact/7hEnngQsEPRGB1uY6MMXGc, section "Evidence: 22 October").

3. **The Slack nudger.** Brian named it without defining it. The nearest things on record: the herald's re-review asks in an existing thread; its rule "don't be annoying or repetitive: read #pr-market since my last post plus the threads, drop anything already asked or answered, no correction follow-ups, if nothing survives send nothing"; `watchSlack` monitors on posted threads bringing reviewer questions to Brian; and the status board finding that "everything the herald posts in Slack reads as Brian; only its ledger says who posted". Propose a definition (a flow that reminds a named person on an existing thread after N hours without a reply, with the same restraint rules and a ledger), state it as a question for Brian, and spec it under your definition.

## Constraints

- No Tendy migration, ever. Each step lands in today's Tend as a station flow, a kit view, a core field or a guidance change, and is useful on its own the day it lands.
- Flows live in code; agents see work, not routing (`docs/agents/station-rules.md`, skill `tend-flows-in-code`). Code decides verbs and plates; a model writes words.
- Stations assist, never own; provenance ("drawn by", "said by") not locks (AGENTS.md).
- The budget lesson: no agent-to-agent mail as coordination; monitors and state instead (`backlog/agent-spend/issues/`).
- Vocabulary: scarf (never hat), sprout (a session wearing a scarf), kit (the folder a sprout reads first). The code still says worker; that rename is owed, not yours.
- Saved code (`backlog/saved-code/`, all eight questions ruled 25 Oct) is being built in parallel; a locked check becomes a scarf monitor (SC-07), a locked render a board component (SC-06). Use them where they fit; do not re-spec them.
- Tickets already filed that these three lean on: TP-01, TP-02, TP-05, TP-06, TP-07, TP-10, TP-11 under `backlog/tendy-path/issues/`. Reuse them; say which each capability needs and in what order; add only what is missing.

## What you deliver

An Artifact page (HTML, both themes, phone width, no legends, match the Tendy page's style or the design system under `backlog/tendy-companion/design-system-2026-10-07/`): the three capabilities as they would work on today's Tend, each with a flow ("how do I do X" end to end), what exists today and what is missing (verified in code with file:line), the small steps in order with what each is good for on its own and how it is also a step toward Tendy, a debate on the two or three real choices (for example: herald in the PRs station versus a Workers kit; the attention list as a Lead session versus a kit view fed by asks and the roster; nudger as a monitor versus a station timer), a problem grid, your recommendation marked as yours, questions for Brian with ids (IB-Q1…), and tickets in Why / What / How / Ref shape under `backlog/in-between/issues/` with a README. Ticket style: `backlog/agent-spend/issues/04-brief-once-per-head.md`. Do not commit, push, install or change code. Read the repo and the devbox freely, read-only.

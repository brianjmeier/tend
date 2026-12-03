# UPK-513 — The repository's own docs say how the Upkeep garden lands, and hold his rules

ID: UPK-513
Status: done
Landed: 8af4e7fdac
Type: task
Created: 2026-12-02
Project: upkeep
Blocked by: nothing

## Why

A keeper starting cold reads `AGENTS.md` and `docs/agents/`. Both audits and the lead's own check found his standing rules only in the lead's private notes and in decision rows: tests under two seconds, closed sets as unions, IO injected, only Safety decides permissions, the agent decides harmless actions without a list, one tool for the page and an agent, build after every landing and never install, an isolated review before main, a design look on anything a person sees, no ask to him for a way round Tend, real work data never in Tend's files. `AGENTS.md` still says "Do not push", sends agents to a status file frozen on 25 Nov that he asked to delete on 20 Nov, and never names the render layer he asked to be "really clear on the architecture" (27 Nov).

## What

Before the first Builder lands anything: the landing rule for the Upkeep garden (reviewed, rebased on main, whole suite green, fast-forward push, never while an install runs); how a ticket is closed (`Status: done`, `Landed:`, the index row, one commit with the fix); what in-review means and that it never stays without a Tendy on it; build after landing, keep the previous build, install is his press; which lanes need an independent review; what a Builder never touches. Then the rules above, each where an agent meets it, and the stale pointers removed. The slow and flaky suites and the mirror to his set-up repository may follow the first landing.

## How it is proved

Each rule in the lead's check (`handover/2026-12-02-the-leads-own-check.md` section 5) and each "rule only in the lead's notes" row of the two audits is found in a file of the repository, or listed with why not.

## Ref

`design.md` section 6; the three files in `handover/`.

## Comments

- 2 Dec, 22:19 (FD-R504): on main as 555b4f2243, 5113813e8e and 8af4e7fdac. `docs/agents/rules.md` holds his rules in seven groups with his words; `docs/agents/landing.md` holds how a change reaches main. Every quoted sentence was checked by a script against his recorded words: 108 quotes, none missing. Three rules are the lead's and not his, so they are in `landing.md` only and are his to confirm or strike: never `git stash`; the five kinds of change that need an independent reviewer; no real work data in code, tests, tickets or briefs. Not settled: whether `Project:` is required on every ticket.

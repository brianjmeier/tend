ID: BOARD-15
Status: needs-triage
Type: improvement
Created: 2026-12-04
Project: board-and-comments
Spec: [Board and comments](../spec.md)

# A page in HTML uses Tend's classes and tokens, and is checked for it

**Why**: Brian, 4 Dec: "we need to tell agent to use and verify they use the correct styling classes when using custom html so we are always on style and theme."

**What**: `board.page` and `board.scripted` tell an agent the classes and tokens it may use, from the design system, and refuse a page that styles outside them, naming the offending lines and the class to use. The refusal is the check; the agent does not have to remember to verify.

**How**: Today `page-look.ts:33-35` (`PAGE_COLOURS`, `PAGE_BOUNDS`) allows only four tone classes and a few `var(--…)` colours, refuses written-out colours, and says nothing of type, spacing or layout. Agents are never told of `apps/app/src/design-system.css`. Grow the one list from the design system (one source, not a copy) and extend the refusal to inline sizes, fonts and unknown classes. Per AGENTS.md "What a Tendy reads", the words live in the tool's description and its refusal, not in a skill.

**How it is proved**: A page with an off-theme style is refused with the fix named; the standup and the Roles pages pass after redrawing.

## Comments

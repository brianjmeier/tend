# Tendy companion — reversible feature exploration

Created: 2026-10-04
Priority: P3 — follow the UI/IA audit quick-win pass
State: Original POC preserved; bounded optional-presence/IA follow-up authorized

Brian first parked Tendy behind the audit, then authorized autonomous isolated work after the audit quick-win pass. The original POC remains intact. The follow-up [presence and navigation experiment](experiment/index.html) limits itself to fictional Today, Conversation and Preferences surfaces; production naming, native hosting and execution authority remain later decisions.

## Idea and recommendation retained

The Day assistant has grown beyond organizing a day. Explore Tendy as a continuing assistant identity, with Today as one planning workspace. Conversation, Working for you and Preferences are separate destinations. Stations keep ownership of work; the character is an optional expression of the assistant.

The original POC uses a sprout character tied to Tend's leaf and indigo accent. Character, Compact and Hidden preserve access. Its handoff/pause/review controls are simulations, not runtime controls. The follow-up deliberately narrows the experiment to discoverability, readable questions, named station ownership and optional presence before considering those authority semantics.

## Preserved artifacts

- [Portable interactive HTML](prototype/tendy-poc.html): embedded JS, CSS, fonts and original mascot; no external runtime dependencies.
- [Readable React/CSS source](prototype/src/App.jsx), [styles](prototype/src/styles.css), [original asset](prototype/public/assets/tendy.png) and its [provenance](prototype/public/assets/tendy.provenance.json).
- [Full source archive](prototype/full-source.zip): 97 source/support/evidence files, including build scripts, package manifests and template infrastructure. Excludes borrowed node_modules, transient cache and duplicate dist output. Extract to a separate prototype directory when resuming. Keeping template tests in this archive avoids adding them to Tend's ordinary test discovery.
- [Design QA](prototype/design-qa.md), [verification/evidence index](prototype/verification.json), [Astra review](prototype/concept-review.json), [resolution record](prototype/review-resolution.json), [screenshots](prototype/evidence/index.json).
- [POC readme](prototype/README.md) and [portable HTML hash](prototype/standalone-provenance.json).

Original reports retain their historical local paths and source-task metadata. The durable copied artifacts and full-source archive above are the resume point; the temporary preview URL is convenient while its server lives, not the archive's dependency. The source visual of Day is now also committed at [the audit capture](../ui-audit-2026-10-04/report/screenshots/067-001-day-main.jpg).

## Reference research

- [Grok Bot](https://x.ai/news/introducing-grok-bot): familiar continuing teammate and conversational handoffs.
- [OpenAI Dots](https://openai.com/index/introducing-dots/): named personal agent, visible identity and activity.
- [ChatGPT Mini/Pets](https://help.openai.com/en/articles/11391654-chatgpt-business-release-notes): desktop companion/pet reference confirmed by Brian; optional quick access. Mini behavior was documentation-grounded, while Dots' example workspace was visually inspected.

The POC's “The idea & references” view holds the complete reasoning, naming alternatives, IA recommendation, tradeoffs and questions.

## Decision still open

No production rename or mascot adoption is approved. Tendy is the working recommendation; Kip and Bud are alternatives. Validate discoverability of Today, comprehension of handoff scope and whether the character reduces monitoring effort for Tend's users.

The prototype is a frontend simulation. It does not prove real agents, grants, background execution, expiry, pause acknowledgement, draft-version binding, native windows, persistence or mobile keyboard/touch behavior. Future orchestration belongs in authored station code; any generic presence host must not recognize Day/Tendy semantics.

## Deferred tool promotion

[Promote MCP or tool to Tend](mcp-promotion.md) would let Tendy help the user
bring an MCP server or portable custom tool from Claude Code, Codex, OpenCode
or Pi into a shared daemon-owned instance. Tend-launched sessions would use it
through Tend MCP. Deterministic inspection, planning, application, verification
and undo helpers would handle repeatable work; Tendy would resolve preferences
and exceptions with the user, including who gets access. Brian deferred this
nonurgent idea on 2026-10-06. It adds no runtime authority or changes to the
retained companion prototypes.

## Tickets

- [TENDY-01 — Revisit the assistant identity and optional companion](issues/01-revisit-companion.md)
- [TENDY-02 — Promote MCP or tool to Tend interactively](issues/02-promote-mcp-or-tool.md)

## Comments

### 2026-10-04 — Parked by Brian

“for tendy just keep it in backlog with prototype and all so we can pick it up later.” The audit is the current priority; this remains a separate deferred feature.

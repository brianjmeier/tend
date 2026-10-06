# Tendy — a companion for Tend

A separate feature POC, October 4, 2026. Recommendation: Tendy is the continuing assistant identity; Today remains the schedule workspace. Conversation, delegated work and preferences have distinct destinations. The original sprout character is optional.

Open `tendy-poc.html` for the self-contained version. Its CSS, JavaScript, fonts and original mascot are embedded. The local preview is http://127.0.0.1:8791/tendy-poc.html.

The “The idea & references” view contains the full recommendation, naming alternatives, ownership constraints, research sources and questions to test before shipping.

## Try it

- Shape an afternoon and accept or adjust the proposal.
- Start a handoff; select research and drafts to explore both work and review. Change scope or end time, cancel edits, pause, resume and take it back.
- Advance the demo to get prepared artifacts and an explicit review decision. Keep a draft, request a shorter version or record a demo post.
- Choose Character, Compact or Hidden; quick chat remains the same assistant.
- Open a prepared result and its example station view; follow the return path to the handoff.
- Simulate an unavailable calendar and restore it in the demo.

## Scope

This is a frontend simulation with example data and scripted responses. It does not run real agents, enforce real grants, use a calendar, send a message, publish, or alter Tend. End times describe the example handoff; they are not connected to wall-clock background scheduling. Preferences last for the prototype page session.

The companion is docked inside the web POC. Native floating-window behavior, mobile keyboards/touch, daemon integration, cross-station delegation, permission enforcement, persistence and long-running work are future implementation/verification work. The existing audit remains separate and incomplete.

## Sources

- Grok Bot: https://x.ai/news/introducing-grok-bot
- OpenAI Dots: https://openai.com/index/introducing-dots/
- OpenAI Mini/Pets: September 11, 2026 section of https://help.openai.com/en/articles/11391654-chatgpt-business-release-notes
- Tend: `docs/rebuild-plan.md`, `docs/design-system.md`, kit token/fonts/icon definitions and current alpha.67 Day capture from the audit.

Interpretations and recommendations are our own. Dots’ workspace/character example was visually inspected. Mini behavior is based on official documentation and the user’s confirmation of the reference. The Tendy asset is original generated art; exact asset provenance is in `public/assets/tendy.provenance.json`.

## Verification and source

See `design-qa.md`, `verification.json` and `evidence/`. Build succeeded with the user's existing installed dependencies; no package installation. Runtime versions are recorded in `runtime-provenance.json`. Source-only clean install was not tested.

The reusable source is in `src/`. After rebuilding client files, `scripts/build-standalone.py` embeds them into `tendy-poc.html`. The browser preview uses the built output, avoiding stale development hot-reload state observed during iteration.

Only this prototype folder changed. No Tend application source, daily-driver configuration or audit artifact was changed by this feature POC.

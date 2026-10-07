# Tendy — start here

Tendy is one recognizable identity expressed through many instances. **“Tendy is
tending your sessions.”** Today holds planning; station helpers and session
tenders retain their own conversations, owners and authority.

**Start with [the scoped project map](projects.md).** It separates six UI/platform
projects and five policy/research/capability projects, each with an explicit
finish line. The design library is complete; production gates retain their
own status.

**New agent:** read [the handoff](HANDOFF.md) before changing code. It contains
the reading order, current implementation state, first task, ownership map,
verification boundaries and a ready-to-use kickoff prompt.

| Need | Go here |
| --- | --- |
| Understand the product and confirmed choices | [Framing](framing-2026-10-06.md), then [latest session-tending decisions](session-tending-decisions-2026-10-06.md) |
| Find the next bounded project | [Eleven scoped projects](projects.md), then [milestone roadmap](roadmap.md) |
| Resume the code already written | [Implementation snapshot](implementation/README.md) |
| Understand today's doubles and AFK coupling | [Current tending policy](current-tending-policy.md) |
| Understand the live board boundary | [Live element contract](live-board-elements/spec.md) and [adversarial review](live-board-elements/adversarial.md) |
| See the intended release experience | [Release shape](release-shape.md) and [product alternatives](release-adversarial.md) |
| Review the current component language | [Local HTML canvas](design-system-2026-10-07/index.html), [coverage and checks](design-system-2026-10-07/README.md), [design discussion](design-discussion-2026-10-07.md) |
| Consider the latest main NIGHT findings | [NIGHT integration and existing ticket owners](night-integration-2026-10-07.md), [Last night board](design-system-2026-10-07/screens/21-night-results.html) |
| See the visual experiments | [Original POC](prototype/tendy-poc.html), [later experiment](experiment/index.html), [comparisons](experiment/review.html) |
| Understand the historical stable-build evidence | [Alpha.75 identity](../ui-audit-2026-10-04/delivery/alpha75-release-identity.json), [gate record](../ui-audit-2026-10-04/delivery/alpha75-gates.json); earlier rollout/postmortem files are unavailable in this package |
| Find deferred tool sharing | [MCP/tool promotion](mcp-promotion.md), TENDY-02 |

The prototypes are simulations. The isolated candidate now passes TENDY-05's
integration types and generic compiled desktop/persistence proof. Neither is the
installed alpha.75 build. Inherited continuity passes, and actual Goals desktop proof passes with final
retakes/PR pending. Mobile editing and general per-session policy remain open;
no general Tendy release has been completed. The local component canvases and
NIGHT additions are design specimens, not a deployed redesign.

Later explicit human decisions supersede earlier recommendations. In particular:
Tendy is many instances; tending is not AFK-only; assignments have agreed,
deterministic and/or bounded termination; Pause suppresses all activation rules
until explicit Resume. The rejected compound instance names are not an agreed
label scheme. See the latest decisions for what is confirmed versus proposed.

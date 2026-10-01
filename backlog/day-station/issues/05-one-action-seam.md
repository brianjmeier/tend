# DAY-05 — One action seam for the person and every agent, and the assistant's capabilities

ID: DAY-05
Status: ready-for-agent
Type: architecture
Priority: alpha
Created: 2026-10-01
Blocked by: tend#449
Spec: [Day station plan](../plan.md) · ADR `docs/adr/2026-10-01-every-ui-action-is-agent-callable.md`

## Problem

Tend's principle (Brian, 2026-10-01): everything a station's UI can do, an agent
can do. Exposed never means every agent may call it; it means a station can
grant it, and Brian picks which agent holds what. tend#449 made every UI action
of Backlog, PRs, Workers, Retrospective, Tunnels and Shells callable by grant,
but each action still has two faces: the view's dispatch and the agent's tool,
with confirmation, review and records wired at each caller. Doubles, the Day
assistant and the DAY-03 project agents are each special cases of "an agent
acting where the person acts".

## Outcome and acceptance

1. **One seam.** An action is declared once. The person's press and every
   agent's tool call are callers of the same module; access, confirmation, the
   reviewed-grant gate and the journal record live in that one place. A test
   proves the person, a granted agent and a double call the same Close PR and
   each meets the same confirmation, review and record.
2. **The Workers actions still held only by Workers' own agents** (archive, file,
   new/rename/remove folder, sort, group, promote, models, babysit) become
   grantable to other agents without taking them from Workers' agents (the core
   change the expose pass proposed: delegable beside the station's own route).
3. **Push a held fix** is exposed like every other action and held by nobody
   until granted. **Clean up** asks for confirmation on the page and requires it
   from an agent.
4. **Day's own actions** are exposed the same way.
5. **"What the assistant may do"** in Day's settings: every station's
   agent-callable actions (from `tend.stations.actions()`), ticked per action.
   Ticked ones ride the assistant's reviewed grant; unticked ones stay available
   as a generic proposal (`proposeAction {station, action, input, reason}`) that
   Brian's Take runs through the owning station's own path, with its
   confirmation.
6. **The assistant** runs in the main checkout (a Day setting); its prompt
   forbids shell tools that act outside Tend; it gets the context-replacement
   tool (landing still behind Brian's press).
7. **Backlog publishes the spec text** so a double's brief carries the spec, not
   only its state.

Tend core learns no workflow concept; an ADR records the seam beside the grants,
reviewed-grants and every-UI-action ADRs. Tests first.

## Comments

2026-10-01 — Brian: the seam and everything after it is its own PR, stacked on
tend#449.

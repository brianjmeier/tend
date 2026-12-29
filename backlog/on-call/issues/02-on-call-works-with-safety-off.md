ID: ONCALL-2
Status: in-review
Landed:
Type: feature
Created: 2026-12-28
Project: on-call
Reports: e4164a3cda977f790ea813fd4f95323885b78f4d2396f89ce9b1d740f70f363e

# On-call works with Safety off

**Why**: On-call started nobody while Safety was off, and ended the Agents
it had when Safety was turned off. Whoever chose to let every call through
got no help with an incident, and lost the help already at work.

**What**:

- An incident gets an Agent whether Safety is on or off, and turning Safety
  off ends no Agent. Automations off still stops On-call.
- The set-up and what On-call needs say what differs while Safety is off: an
  Agent is still told On-call's rules, but Tend refuses it none of its calls
  and asks nothing before a Slack post.
- On-call learns in which thread an Agent posts only while Safety is on. An
  Agent started while Safety is off is told to say in the thread itself that
  it stops.

**How to verify**:

- With Safety off, a new incident starts an Agent, and `oncall.check` is
  ready.
- With an Agent at work, turn Safety off: it works on, and no card appears.
- With Safety on, an Agent's call that acknowledges an incident is refused.

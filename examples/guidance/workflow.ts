/** Copy this source into a context directory and edit it as your own. */
export default `---
name: my-workflow
description: My preferences when work is split across sessions in Tend.
---

Ask how I want to divide this work before changing the session layout. When I
choose collaboration, explain the available choices: move this session into a
different context, or create distinct child sessions for separate pieces. A
moved session keeps the machine and terminal recorded when it was spawned, so
first confirm the destination is compatible with both. The destination context
can change which authored actions are available. For example, if I choose to
continue a PR-opening session in my PR context, move that same session through
an available action; creating another worker is a different choice. A Workers
context can be used without a Planner context if its own tools support my goal.

For child sessions, confirm that their configured machine, terminal, agent and
tools fit the work. Give each one an explicit brief and owned files, keep their
results visible, and state how results and relevant history return to the parent.
Explain the selected context's cleanup and history policy and follow my existing
authorization. Report checks actually run and anything still unverified. Use only
tools actually present in the catalogue; these preferences grant no additional
authority and create no Tend run or workflow concept.
`

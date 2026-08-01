# Tend vocabulary

Tend is a UI for the workflows its user writes: contexts hold the sessions they
control, sessions move between them, and the work stays visible and takeable.
It is also the surface where the agents inside those sessions and the person
watching them see each other. Tend renders the workflow; it never defines one —
which is why no word below names a workflow concept. The three that follow are
the whole vocabulary.

## Context

A context is trusted user-authored TypeScript code that controls a set of
sessions and presents itself on the Tend canvas. A context may implement any
behavior the user chooses, including a workflow, monitor, loop, or integration.

“Group” is not a Tend concept. UI regions such as Workers, PR Babysitters, and
PR Reviewers are contexts, not containers inside another context.

## Session

A session is an actual Zellij session running a user-chosen program. Tend does
not redefine or wrap the program's own conversation or execution model.
Opening attaches to Zellij, closing detaches, and stopping uses normal Zellij
and program behavior.

A session is controlled by exactly one context at a time. Moving a session to
another context transfers that control; a session is never simultaneously in
multiple contexts. This association survives context reloads and Tend daemon
restarts until an explicit toolkit action transfers or removes it.

That rule is the first value proposition's mechanic: a session is one visible
piece, and moving it between contexts is how work moves through the workflow
its user wrote.

## Canvas

The canvas is Tend's single shared visual surface. Contexts render themselves
and their controlled sessions onto it. Tend provides the rendering and
interaction substrate, but the canvas has no workflow semantics of its own.

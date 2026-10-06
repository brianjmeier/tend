# Day review flows

Day opens collaborative work in ordinary Tend session tabs. The session owns its
native conversation and board; Day does not implement a separate chat, model
picker, sidebar, board renderer, or fixed set of review items.

- `openReview` opens or reuses a Day-owned session for planning, an actual pending
  proposal, catch-up, wrap-up, or a completed meeting. Titles use
  `Day Assistant | <subject>`. Identity comes from the `day-review` ref, not the
  display name. Kind and source identity are kept distinct.
- `checkTranscript` resolves the current calendar occurrence and opens the same
  kind of foreground session. Its initial brief requires matching the exact
  recording before reading it. Missing recordings are explained in the
  conversation; no polling monitor or hidden delegated reader is created.
- These opening actions require the person or an explicit reviewed delegation.
  Review sessions receive no grant to launch further reviews. The periodic loop does not launch or
  retry transcript readers, and old recurring-read settings no longer run.
  Existing already-running sessions are not killed by this change.
- Review sessions can read Day's published facts and Backlog, author their own
  board, and propose changes for the person. They do not inherit the singleton
  assistant's Tend grants for memory, mail, or direct external actions. Worker
  transcript access is not implicitly widened. These grants govern Tend tools;
  the session program still controls its own shell, filesystem, and connector
  capabilities. The review brief instructs it not to edit files or run
  code-changing commands; this is not an enforced filesystem sandbox.
  Transcript review requires read access through the program's configured
  Fireflies tools or source material supplied by Brian.
- Provider evidence distinguishes meetings from personal or unknown calendar
  events. Personal/unknown events remain visible as occupied time. Meeting
  actions require positive evidence; titles such as Lunch are not blacklisted.
  Older snapshots without evidence remain readable and become classified after
  the next normal calendar sync.
- Calendar presence is not proof of a recording. Review is an explicit action,
  and the agent must report missing or ambiguous source material honestly.

Opening a session brings it into view using normal tab navigation. After that,
Tend's existing session lifecycle and board toggle apply. Navigating elsewhere
has the same behavior as in any other Tend conversation; this change does not
add a special execution lifecycle to the renderer.

The Day view keeps bounded edits and settings in dialogs. It uses existing kit
components and design tokens. Consequential existing actions remain explicit;
opening a review does not apply proposals, send messages, publish a report, or
start overnight work.

# Pairing preview

Copied from Tend's Pairing example on 2026-09-08 and, on 2026-09-09, made a
thin wrapper over the shared desk and backend (`docs/pairing-on-workers.md`):
`backend.ts` hands `lib/pairing-backend.ts` its static roots and this Mac as
the machine, and `tend.view.tsx` keeps the region rows of its own while its
`Desk` is `lib/pairing-desk.tsx` over the draw's roots. Open **Pairing**, use
**Open pairing…**, then **Pair** on the session to see Files, Board and Chat.
The local roots are the Tend repository and Brian's Tend setup; the tree may
switch between them, the first is a session's own. TypeScript completion uses
the already installed language server and Tend's TypeScript. The agent uses
the same subscription profile/model as Personal Workers. No prompt is sent when
opening the session.

This context is always local on this Mac and independent of Work/Personal. It
is the profile-independent preview; the Workers desk is the same desk over
each Worker's own recorded checkout, on that Worker's machine.

Files are revision-checked on save, with an 8 KiB edit limit. The root paths,
Pi arguments and language-server paths are explicit in `tend.context.ts`. The
context uses Brian's copied `lib/file-authoring/` helpers, shared with Workers
(in step with Tend's `examples/file-authoring`, verified on Darwin arm64 and
Linux x64). The helpers live under the shared `lib/` directory so collection
never routes back into a context. They do not import Tend application source. `types.ts` re-exports the shared shapes from
`lib/pairing-types.ts`. A normal Brian setup bootstrap links this directory.

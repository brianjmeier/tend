# Pairing preview

Copied from Tend's Pairing example on 2026-09-08. Open **Pairing**, use
**Open pairing…**, then **Pair** on the session to see Files, Board and Chat.
The local roots are the Tend repository and Brian's Tend setup. TypeScript
completion uses the already installed language server and Tend's TypeScript.
The agent uses the same subscription profile/model as Personal Workers.
No prompt is sent when opening the session.

This context is always local on this Mac and independent of Work/Personal.
It is a preview of the intended Workers file experience, not the completed
Workers integration. That integration needs the selected worker's recorded
checkout and machine; the copied backend currently refuses Linux/remote files.

Files are revision-checked on save, with an 8 KiB edit limit. The root paths,
Pi arguments and language-server paths are explicit in `tend.context.ts`.
The context owns its copied `file-authoring/` helpers and does not import the
Tend application source. A normal Brian setup bootstrap links this directory.

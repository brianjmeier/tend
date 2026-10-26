# UPK-104 — Sending while a file is still attaching sends at once and finishes attaching behind a loader

ID: UPK-104
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

R-164 (report 70). Brian pressed send while an attachment was uploading and got the toast "A file is still attaching — one moment."; the message did not go and he had to send it again. `send()` in `packages/renderer/src/sessions/SessionSurface.tsx` returned early whenever `uploading > 0`, because the send verb needs the uploaded attachment refs. Brian: "we should just send the message optimistically keep attaching, show a loader on the 'sending' message".

## What

- Send and follow-up with uploads in flight still send: the words, the finished attachments and the uploads in flight are taken, and the draft and attachments clear at once.
- The conversation shows the message as sending at once: its words, a chip per file, and a loader on each file still attaching (`AttachingRow` in `Transcript.tsx`, built on the kit's `UserTurn`).
- When every upload resolves, the existing send verb is called with all the refs (follow-up keeps `queue` delivery through `controller.prompt`'s new `delivery` option); the sending row gives way to the normal outgoing entry. The agent never receives the message before its files.
- A failed upload marks the file and offers Retry (re-uploads, then sends), Send without it, and Delete. Delete puts the words, and the files already attached, back into the composer when the draft is empty; otherwise the draft is kept and those files are discarded.
- `useAttachments` now tracks each upload on its own, so a sending message owns its uploads and the composer no longer adds them back.
- Answering an input keeps the "text only" refusal, now also while a file is attaching. Local commands are unchanged. The toast is gone.

Tests: `packages/renderer/src/sessions/SessionSurface.test.tsx`, "sending while files are still attaching".

## Comments

- Landed in the commit that adds this ticket.
- A message sent while files attach can land after a later message sent without files; nothing reorders them.

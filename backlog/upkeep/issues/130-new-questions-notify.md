# UPK-130 — Brian hears about a new question from an agent he isn't looking at, in Tend and on macOS

ID: UPK-130
Status: done
Type: bug
Created: 2026-10-27
Project: upkeep

## Why

R-208 (report 104). When an agent asked Brian a question (`sessions.ask`) from a session he wasn't viewing, nothing told him; he found it only through the sidebar's Questions count or the Questions page, so a waiting agent could sit blocked for hours. Nothing raised a notice on a new open ask, and the native shell had no system notification. Brian chose (26 Oct) "In Tend, plus macOS when away".

## What

- `AskNotices` (`packages/renderer/src/shell/AskNotices.tsx`) reads the open-asks listing whenever the per-session ask counts change, and keeps the asks it has seen, keyed by session and ask id. The first listing, and the first after a reconnect, only seed that set.
- A new ask from a session that is not in a visible pane or its own window raises a notice in the Shell's notice stack: the session's name, the first line of the first question, a `waiting` chip when it waits, and Open (`openSessionNow(id, "replace")`). A waiting one stays until dismissed; one that doesn't wait lasts 8 seconds. Several new asks in one listing raise one notice ("3 new questions") whose Open goes to the Questions page. An ask from a session in view raises nothing.
- When Tend's window isn't focused, each new ask also goes to the `AskNotifierPort` (`packages/renderer/src/platform/ask-notifier.ts`) with the session's name as the title and the first line (prefixed `Waiting:` when it waits). Web and mobile install nothing and stay quiet. The desktop adapter (`apps/desktop/src/adapters/ask-notifier.ts`) calls the official notification plugin (`plugin:notification|notify`), asking permission once, the first time, and sending nothing after a refusal.
- `native/tend-shell` registers `tauri-plugin-notification` (desktop only) with the three permissions it needs: is-permission-granted, request-permission, notify. AGENTS.md's Tauri line names notifications.
- The desktop plugin has no click callback. A click on a macOS notification brings Tend to the front. Then, on the first window focus after notices went out while it was away, Tend opens the session they named, or the Questions page when there were several, and clears those in-app notices.

Tests: `packages/renderer/src/shell/AskNotices.test.tsx` and `apps/desktop/src/adapters/ask-notifier.test.ts`.

## Comments

- Landed in the commit that adds this ticket.

# UPK-164 — A secret ask with a sign-in address shows an "Open sign-in page" link, and a failed auto-open is not final

ID: UPK-164
Status: done
Type: bug
Created: 2026-10-27
Project: upkeep

## Why

R-250 (report 140). Brian allowed a Worker's `ask_gcloud_auth`, but Google's sign-in address never opened on his computer, and nothing on screen let him open it. The Allow and the code asks are pi conversation dialogs (`ctx.ui.confirm` arrives as a `permission` ask; `ctx.ui.input` with Tend's secret envelope arrives as a `secret` ask carrying `open`). They render in the session (SessionSurface / Transcript) and in station rows and desks (`lib/ask-answer.tsx`), never on the Questions page.

- The kit `SecretField` had no link, so the session's secret ask and the row's secret ask drew only the masked field. Only a `questions` ask's secret had a link.
- `askFollowThrough` marked an ask followed before opening, so an opener that reported failure (`openExternalHref` returning false) made the one automatic open final.

## What

- Kit: `SignInLink` ("Open sign-in page", with the address's host beside it, never the address) and `SecretField`'s optional `open: { address, onOpen }`, which draws it beside the masked field. Exposed to station views.
- Session: Transcript passes the secret ask's address to `SecretField`; a group's secret question uses `SignInLink`.
- Stations: `lib/ask-answer.tsx` draws the link beside a row's secret field and in `RowQuestion` via `SignIn`, which uses the kit's `SignInLink` when the installed kit has it (`signInLinkOf`), else a plain "Open sign-in page" press.
- Follow-through: `askFollowThrough.follow(sessionId, ask, open)` commits the ask as followed only when the opener returns true; `useAskFollowThrough` uses it. `addressToFollow` keeps its meaning.
- Not changed: the spec's "note the answer before awaiting it" in `AskAnswer`. A confirm reaches the row as a `permission` ask, which is already noted after a row unmounts; a regression test now covers it (the spec said it failed today; it did not). Moving the note earlier would break "an answer whose request was replaced records no follow-through".

Tests: `packages/kit/src/secret-field.test.tsx`, `packages/kit/src/ask-follow-through.test.ts` (an opener returning false leaves the ask unfollowed, then one that returns true opens it once), `packages/renderer/src/sessions/SessionSurface.test.tsx` (link with host, opens on press, no draft or log carries the address), `examples/stations/brian/stations/workers/tend.view.test.tsx` (row link with host; Allow on a row that leaves before acknowledgement still opens once), `examples/stations/brian/lib/ask-answer.test.tsx` (a kit lacking `SignInLink` still offers the link).

## Comments

- Fixed in the commit that adds this ticket. Size: install (kit, renderer); the station half works on the installed kit with its fallback press.

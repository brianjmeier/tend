# UPK-175 — Every press on a question card works or says why: an asker that's gone, replaced or out of reach is named

ID: UPK-175
Status: done
Type: bug
Created: 2026-10-27
Project: upkeep

## Why

R-265 (report 152). On the Questions page Brian pressed "Backlog lead" on a Backlog question asked 5 days ago ("Backlog's spec worker on THE-6301 gave up after 4 tries…"). Nothing happened. The card's buttons passed `row.sessionId` straight to `openSessionNow`, which does nothing when that id is not a session on the client's board.

Diagnosis of the card: the ask is `ask:69a37f5b-…`, raised by `sess-83d26bb8-d953` (amber-hawk), a "Backlog lead" on dev-brian. It is not alive. It is one of three sessions on Backlog carrying the `backlog-lead/lead` ref, all created within 27 s on 2026-10-22. merry-tern is the one still working. At the time of the press, dev-brian was dropping requests (channel timeouts, `board/stream` failures in daemon.log). So Brian's card was both a replaced lead and an asker on a machine out of reach.

## What

The card works out its asker's standing from the board the client actually holds (`packages/renderer/src/shell/asker-standing.ts`). That board is what a press can open, and every daemon version already sends it, so the wire stays the same:

- **here**: the press opens the asker, as before, on whatever machine it is.
- **replaced**: the asker stopped, and a working session on the same station carries every ref it carries. The button reads "Backlog lead (now merry-tern)", and it and Open board open that session. If several sessions qualify, the newest wins.
- **out of reach**: the card is under an unreachable machine. The buttons become plain words, "Backlog lead · on dev-brian, out of reach".
- **gone**: the asker is on no station of the board. The words say "asked by Backlog lead, which is gone". The status reads "its asker is gone; answer to close it, or dismiss" instead of "waiting", and the header's waiting count leaves it out. Dismiss answers each question with "Dismissed: its asker is gone". It is not offered for secret asks.

Answering works in every case. ⌘K "open lead" is untouched.

Deviations from the spec:
- The standing is computed in the renderer, not added to the open-asks listing. Remote daemons on older builds would refuse a new required field (`expectExactRecord`). The board is also the true test of "can this press open it".
- There is no archived case. `openAskSessionsOf` lists only sessions on stations, never `document.archived`, and no read-only archived-session view exists to open. An asker the board no longer holds reads as gone.
- An answer to a replaced asker still goes to the asker's own session, as before. Routing it to the successor would change delivery semantics and is left out.

## Comments

- Tests: `packages/renderer/src/shell/asker-standing.test.ts` and `QuestionsPage.test.tsx` cover the replaced, out-of-reach, gone and secret cases, plus Brian's card as a fixture (dev-brian, three Backlog leads sharing the ref).
- Landed in the commit that carries this ticket (fix(renderer): every press on a question card opens its asker, its successor, or says why it can't).
- Size: install. No station code changed.

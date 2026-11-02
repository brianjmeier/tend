# UPK-327 — An over-long requests.progress note is clipped at its source and never turns a station to "Failing"

ID: UPK-327
Status: done
Type: bug
Created: 2026-11-02
Project: upkeep

## Why

R-454 (report 269). On 2 Nov around 19:30 UTC the dev-brian database panel showed "Failing · dev-brian" with the tooltip "requests.progress.note is 1294 characters; it keeps at most 1000". One refused note threw out of Pantry's pass, so the whole station stood as failing, and the refusal did not say who wrote the note.

### Which caller it was

Pantry's `waitsNoted`, and no other. dev-brian's daemon journal holds 20 refusals of this kind, from 22:13:43 to 23:16:15 UTC on 29 Oct, the last at 1294 characters, each under "the pantry loop failed" with its stack in `pool.ts` at the `requests.progress` call. The clip reached ai-sharing at 23:18:59 UTC that day (`1df7a51400`), and the journal holds no such refusal after it, including all of 2 Nov. No Rust code calls the verb: `dioxus/` names it only in the generated `tend-wire` file.

So nothing wrote a 1294-character note on 2 Nov. The tooltip repeated a failure from 29 Oct, the one UPK-278 was filed for. Why the panel still stood on it on 2 Nov is not answered here: the devbox was unreachable at the time and "Retry connection" was on offer, so a last-known frame is the first place to look.

## What

- `waitsNoted` clips to the SDK's `REQUEST_PROGRESS_MAX_LENGTH`; Pantry's private `PROGRESS_NOTE_MAX` is gone, so the two limits cannot drift.
- A refused `requests.progress` no longer leaves the pass. It is noted once per request id in Pantry's events, the ask stays pending, and the next pass tries again; a note that lands, or an ask that ends, clears the record. A stopped pass still stops.
- The daemon's refusal of a malformed `requests.progress` names its caller: `From station "pantry": requests.progress.note is 1294 characters; …`, or `From session "…"`. The refusal keeps its `input-shape` code.

## Comments

- Tests: `pantry/pool.test.ts` ("a waiting note longer than requests.progress keeps is clipped to it", "a refused waiting note leaves the pass whole…") and `apps/daemon/src/stations/station-requests.test.ts` ("an over-long note is refused naming the station or session").
- The clip test passes without this change, because the clip was already there; removing the clip makes it fail. The other two tests fail on the code before this change.
- The spec said size `reload`, but the refusal text is daemon code, so this is `install`. The station code calls nothing new from the daemon.
- Landed in the commit that adds this ticket (R-454 · UPK-327).

# UPK-407 — Board refusals leave by themselves, never cover the board, and background saves never show one

ID: UPK-407
Status: done
Type: bug
Created: 2026-11-11
Project: upkeep

## Why

R-549 (report 294). On a board held by the devbox, "brian_theoai_ai@dev-brian didn't answer board.patch within 5 s; it may have been done — retry with the same requestId" sat in the middle of the board and never left. `BoardCanvas` and `Stage` drew every board refusal as a floating `<Toast standsMs={null}>`, so it stood until another action cleared it. Often it came from a save Tend made by itself: the page-height measure patch called `setRefusal` for any failure that did not mention "revision", timeouts included. The wording was the agent-facing `machineDeadlineMessage`. Brian added: the message should never be over anything.

## What

- The measure patch never sets a refusal. On failure it forgets the heights it sent, so the next pass sends them again.
- `RefusalToast` (`packages/renderer/src/boards/RefusalToast.tsx`) owns a board refusal's lifetime and place: it leaves after `TOAST_MS` on the injected timers, and a press or Escape closes it sooner; the refusal is cleared, so the same sentence can show again. It sits in its own row below the sheet, in the layout (kit `Toast rest`), so it never covers shapes or controls. `BoardCanvas`, `Stage` and `DeskStage` (both first-board refusals) use it. Kit `Toast` takes an optional `onPress`.
- `machineDeadlineMessage` moved to `packages/protocol/src/machine-deadline.ts` beside `refusalForPerson`, which turns that sentence into "<machine> didn't answer in time; the change may still land." for people. The client error carries no code (both transports throw `TransientFailure` with the message only), so the reader matches the sentence next to the one function that writes it. The daemon's agent-facing message is unchanged; `product-copy.ts` re-exports it.
- Tests: `BoardCanvas.comments.test.tsx` (a deadline-refused measure shows nothing and is sent again), `BoardCanvas.test.tsx` (auto-dismiss on the injected clock, press and Escape close it, its own row outside the sheet, plain deadline wording), `machine-deadline.test.ts`.

## Comments

- Landed in the commit carrying `R-549 · UPK-407`.

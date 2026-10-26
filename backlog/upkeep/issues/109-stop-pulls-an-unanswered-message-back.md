# UPK-109 — Stop is always there while a message is on its way, and Stop before any output pulls the message back into the composer

ID: UPK-109
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

R-166 (report 72). Brian sent a message too early to a resting Worker. The composer showed Send, not Stop, so he could not take it back: `running` in `SessionSurface.tsx` was `model.status === "running" && alive`, false while a resting session revives even with words on their way. And Stop on a message the model never answered only stopped the turn; getting the words back took a separate Edit press.

## What

- The composer shows Stop whenever there is something to stop: a running turn, words on their way (sending, or accepted while the session revives), or Brian's own queued message. One derived value, `stoppable`, goes to the composer, Esc and the deferred-controls Stop.
- Stop calls one new daemon verb, `sessions.recall`. The daemon decides, at one instant, whether Brian's latest message has had any output (an assistant text, a tool call or an ask; thinking alone is none):
  - a send still waiting on its revive is taken back and never delivered (the prompt answers `recalled`);
  - his queued messages are withdrawn, as before;
  - a delivered message with no output yet: the turn is stopped and the message leaves the conversation through the same generic rewind edit-and-resend uses (`relaunch` with `rewind`, keeping the draft);
  - after the first text token or tool call it is a plain stop and the message stays.
- The words and attachments come back: straight into an empty draft, or, when Brian has typed something since, kept beside the draft as a one-press Restore.
- The fakes for Pi, Claude Code, Codex, OpenCode and the fake agent gained `ponder` (thinking only, then waits) and `mumble` (one text token, then waits) cues; recall is tested on all five.

## Comments

- Landed in the commit that adds this ticket (`fix(conversations): Stop before any answer takes the message back into the composer`).

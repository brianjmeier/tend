# CFG-02 B1: explicit freeform submission

Base: PR #182 head `e9047029` (tool body rendering), stacked on PR #180.

Selecting the custom-response sentinel retains the complete current composer
draft. No effect sends those words to the next input. Every input displays its
current answer target beside the composer and needs explicit submission. While
custom mode is awaiting an input, Enter cannot fall through into an ordinary
prompt; Use as message explicitly leaves that wait after the selection settles.
The state tracks only the wait, never a second copy of the draft or inferred
request origin. A late selection refusal cannot restore old text over new text.
Text-only answers refuse attached files speakably.

Changed paths: SessionSurface.tsx and its tests; option-cards.ts contract comment;
configurable-chat-fixture.tsx; this receipt. No chat controller, daemon, protocol,
request-lifetime/correlation, or installed configuration change. B2 remains gated.

Verification:
- Behavior-first regression failed on automatic forwarding, then passed.
- 112 tests passed across SessionSurface, option-cards, chat-session; 539 assertions.
- Core/UI/examples TypeScript and dependency/runtime gates passed.
- Desktop/mobile builds passed with existing large-chunk warnings. No Rust or
  sidecar code changed; sidecar build was verified in the preceding A slice.
- Real browser: custom selection response count one and draft retained; changed
  draft retained on input arrival, reconnect and part replacement; explicit send
  alone raised response count to two and cleared the draft. Reconnect restarted
  the fixture subscription (counter one to three); no extra answer was sent.
- Phone 390x844 layout inspected; viewport restored. No installed/live Pi or
  device verification claimed. Prior full-suite limitations remain as recorded
  in composition-receipt.md; no blanket full-suite pass claimed.
- git diff --check passed.

Open questions: request lifetime/origin semantics remain B2 work, not inferred
from whichever input happens to arrive next.

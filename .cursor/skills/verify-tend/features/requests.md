# Station requests

A station can ask another station for work. The person opens the receiving
station's request count, inspects the opaque input and refuses with one line;
the sender can read the answer with its author recorded.

## Sub-features

- `request-open`: an authored action opens a durable addressed request.
- `request-list`: both sender and receiver headers expose their own requests.
- `request-inspect`: full input disclosure preserves the exact JSON.
- `request-refuse`: Refuse requires a reason and records the person's answer.
- `request-keep`: Keep or Escape dismisses the reason without answering.
- `request-recovery`: a committed request survives restart before an answer.

## How to get to it (user POV)

- Press Verification receiver in the sidebar, then its `1 request waiting` count.
- Press Verification requester, then its `1 asked` count, to inspect what it asked.
- Open the same station through the Jump to palette, then use its header count.
- Use the Tend CLI to invoke the station's `ask` action or read `requests.list`.

## Driving it with verify-tend and Playwright

Preconditions:

- A fresh generated `run` launches both fixture stations and creates its own
  uniquely identified request. Use the full launch command in the skill.
- For manual `serve`, doctor the printed manifest, then seed through this actual
  user-callable action (use a fresh serve run before repeating this literal id):

```sh
.cursor/skills/verify-tend/helpers/verify-tend call "$TEND_VERIFY_MANIFEST" \
  actions.verify-requester.ask \
  '{"id":"manual-verification","goal":"Prove the station request refusal path."}'
```

- **Receiver entry.** `page.getByRole('button', {name: 'Verification receiver', exact: true}).click()`,
  then the button named `1 request waiting`. A region named `Requests` lists
  `verification`, `from Verification requester`, `waiting` and the goal.
- **Inspect input.** Click the summary labeled
  `Full input for verification from Verification requester`. Its disclosure
  contains the literal JSON goal. Capture the waiting row before answering.
- **Open refusal.** Click the button named
  `Refuse verification from Verification requester`. Fill the textbox named
  `Why not, in one line` with `Isolated verification refusal.`. Capture this
  action state. An empty reason leaves the plain `Refuse` button disabled.
- **Keep.** On a separate pending attempt, press `Keep`, or press Escape in the
  textbox. The field closes, focus returns to the row's Refuse, and a fresh
  `requests.list` still shows `pending`. Do not count this path as covered by
  the automatic smoke.
- **Answer.** Click the exact button `Refuse`, or press Enter in its reason
  textbox on a separate pending attempt. Require HTTP 200 from the real
  `/v1/rpc/requests.settle` and a CLI read showing `outcome.state: refused`,
  the exact reason and `outcome.by: {kind: 'user'}`.
- **Sender entry.** Press Verification requester and `1 asked`. Its Requests
  region says `to Verification receiver`, `refused by you` and the exact reason.
- **Proof.** The automatic `run` captures waiting/reason/refused screenshots,
  ARIA, CLI outputs, a browser trace, the RPC and the actual on-disk document.
  It confirms those files survive cleanup. Companion recovery coverage is
  `TEND_ACCEPTANCE=1 /opt/homebrew/bin/bun test tests/acceptance/requests.test.ts`;
  that daemon test does not establish the browser's restart experience.

## Gotchas

- A station action opening the request stamps the station as sender. A direct
  user `requests.open` would instead display `from you` and changes the handles.
- Answering the only waiting request removes the receiver's count. Read the
  durable outcome independently and use the sender's retained `1 asked` list.
- Requests never leave their daemon. A remote receiver needs its own proof.
- The app offers a refusal; a result's shape belongs to receiver station code.
- The automatic smoke covers click-to-refuse and both headers. Keep, Escape,
  Enter, palette entry, full disclosure and restart are additional paths.

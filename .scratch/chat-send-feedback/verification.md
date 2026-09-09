# Chat send feedback: reproduction and verification

Reproduction base: `190e3bd8` (2026-09-09). The isolated fix was then rebased
onto current main, `9b8440f3`, excluding the original worktree's unrelated commits. No installed Tend configuration or live conversation
was used. Tests and the browser fixture use in-memory ports.

## Before the fix

The original controller was exercised with a held prompt response:

| Event | Visible user entries |
| --- | --- |
| Submit “Please check the tests” | One local message |
| Receive an idle draft-save snapshot | Empty |
| Resolve the prompt request | Still empty |
| Receive transcript confirmation | Message returns |

Five regression tests were added and run before application changes. All five
failed: immediate publication, preservation through idle snapshots, late errors
after confirmation, and draft echo protection at controller and component levels.
The component test observed `"already sent"` in the input after the late error
where `""` was expected. The draft test observed `"old words"` after clearing.

Further tests cover identical historical/new messages, repeated admission of the
same edit, queue confirmation before rendering, attachment-manifest matching,
and session-epoch changes.

## Browser check

Run `bun run dev` and open `visual.html?state=chat-send`. The fixture's controls
deliver draft snapshots, transcript updates and request outcomes independently.
The actual `SessionSurface`, controller, transcript and kit composer are mounted.

1. Type a message and allow its debounced draft write to be held. Click Send.
   The input clears, focus stays there, and one message shows “Sending…”.
2. Press **Echo oldest draft**. The older words cannot refill the input and the
   idle snapshot cannot remove the outgoing message.
3. Press **Confirm message**, then **Lose response**. The same message remains
   confirmed, with no restored draft or error notice.
4. Send another message with Enter, type a new draft, then lose its response.
   The outgoing message remains with “Delivery unconfirmed”; the new draft stays.
5. Press **Record silently**, then the message's **Check delivery** action.
   The status resolves from the transcript. The request count stays at two.
6. At a 390 × 844 viewport, sending through the phone composer has the same
   immediate handoff and retained focus. Restore the browser viewport afterward.

### Delayed draft echo

![Message stays visible while the input stays empty](evidence/01-delayed-draft.png)

### Confirmation followed by a lost response

![One confirmed message, no restored input](evidence/02-confirmed-after-lost-response.png)

### Unconfirmed delivery preserves a newer draft

![Recovery is beside the outgoing message; the newer draft remains](evidence/03-unconfirmed-keeps-next-draft.png)

### Phone composer

![Immediate handoff on the phone layout](evidence/04-phone-sending.png)

## Automated checks

- Focused controller, session surface, controller lifecycle, kit, design-system
  and contrast tests: 157 passed on the final main-based branch.
- `bun run check-types`: passed; the UI type check was repeated after the fixture
  and final changes.
- `bun run check-deps`: passed.
- `bun run build`: passed on the final main-based branch.
- `bun run build:mobile`: passed on the final main-based branch.
- Full `bun test`: 4,420 passed, 99 skipped, one failed across 357 files
  (936.88 seconds). The failure reproduced in the desk attachment test: its fake
  chat never supplied an initial snapshot, so the new connection guard refused
  submission. The fixture now establishes a ready conversation; its attachment
  assertion is unchanged. All 93 `App.test.tsx` tests passed on rerun. The full
  suite was not repeated after this test-fixture-only correction.

Dependencies were reused from the existing checkout; none were installed. The
worktree has local dependency links and its own build-cache directories. Earlier
build checks used Vite's runner loader while the top-level dependency directory
was linked directly. The full test suite needs local socket access for its
isolated relay/daemon servers; the first sandboxed attempt could not bind them.

## Limits

This reproduces and verifies renderer behavior, not the installed daily driver's
particular network timing. No live agent messages were sent. Plain prompt errors
do not prove non-delivery, so the recovery action only reads; it never resends.
Display matching uses payload occurrences and epoch fences, not an end-to-end
submission receipt. Unconfirmed custody is local to the retained controller.

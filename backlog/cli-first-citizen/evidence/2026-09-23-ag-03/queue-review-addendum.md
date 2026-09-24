# AG-03 overlap review addendum

The PR's original visual tour in this folder was captured on `54f51b6c`.
It shows the provider picker and session starts, but does not show simultaneous
intakes. This addendum records the behavior test at the local code head
`5b1890ff2f2b0aa3413cfae8ba64d94ee8abc222`, based on PR #332 head
`0bfd711913c714a3ee726ca028d5ecd3bdaf7cf0` through the earlier
opener/arrival reset fix `b6a3d619632b25ca17f9386109bd73ecfd7e01ed`
and the FIFO queue fix `2aca3e078e14fdafe43038439cc6a6ac6b74dde5`.

An intake opened after an opener close or session arrival again wears its
station agent. When A starts on Codex and awaits validation, B picked on
Claude Code shows **Waiting to start…** and its disabled busy press, with no
action dispatched yet. An adjacent action during that wait still wears A's
Codex pick. After A's answer settles, B dispatches on Claude Code. A's
rejection or a queued submit's synchronous throw also releases the next
queued start. An arriving session can close A's card while B stays visibly
queued with its own provider, then B runs against the new roster. Once a
provider has been submitted its trigger is blocked, so a later press cannot
show a different pick from the one the queue carries. A queued start does not
infer that any arriving session is its own: even if A's action answers before
A appears in the stream, A's later arrival leaves B open. B then closes on
its own answer or shows its own refusal. Immediate starts keep the early
arrival close. A queued start whose own session arrives before its answer
therefore stays open until the answer; the generic region has no session id
that could safely tell its arrival from an earlier start's.

The queue belongs to the rendered region. If that region leaves, queued
submits reject and their authored callbacks never run; an already-active
submit may finish with its captured program. If only B's intake disappears
while the region stays, B's abort signal removes it from the queue, and A
still finishes. While B is queued, Cancel and outside dismissal are disabled
so accepted work remains visible until it starts or the view is removed.
This is a liveness tradeoff: a user cannot cancel B from that waiting card.
If A's arrival closed an intake and B was submitted through its reopened
card, A's later success or failure cannot clear B's pending card. The
completion handler checks which submission currently owns that card.

Verification at the code head, using existing locked dependencies:

```text
bun test packages/renderer/src/contexts/RegionView.test.tsx packages/kit/src/view.test.tsx
74 pass, 0 fail, 423 assertions

bun run test:ui (with local Unix-socket access)
2017 pass, 0 fail, 10125 assertions across 146 files

bun run check-types
pass: core, UI and examples TypeScript projects

bun run check-deps
pass: architecture boundaries and daemon runtime ownership

bun run build && bun run build:mobile
pass: desktop and mobile Vite builds

git diff --check
pass
```

No new browser capture was made for the queued state. The source-matched
interaction test checks its visible text, disabled press and retained provider
through the real RegionView/RegionIntake runtime. The original visual tour's
setup script uses Linux `setsid` and `timeout`, which are not available on
this Mac; its older screenshots remain the visual reference for the picker.
The restricted UI run had two `EPERM` failures at local Unix-socket listen;
both passed when the same shard ran with local socket permission.

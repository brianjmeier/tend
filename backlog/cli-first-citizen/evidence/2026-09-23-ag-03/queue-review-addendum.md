# AG-03 overlap review addendum

The PR's original visual tour in this folder was captured on `54f51b6c`.
It shows the provider picker and session starts, but does not show simultaneous
intakes. This addendum records the behavior test at the local code head
`2aca3e078e14fdafe43038439cc6a6ac6b74dde5`, based on PR #332 head
`0bfd711913c714a3ee726ca028d5ecd3bdaf7cf0` through the earlier
opener/arrival reset fix `b6a3d619632b25ca17f9386109bd73ecfd7e01ed`.

An intake opened after an opener close or session arrival again wears its
station agent. When A starts on Codex and awaits validation, B picked on
Claude Code shows **Waiting to start…** and its disabled busy press, with no
action dispatched yet. An adjacent action during that wait still wears A's
Codex pick. After A's answer settles, B dispatches on Claude Code. A's
rejection or a queued submit's synchronous throw also releases the next
queued start. An arriving session can close A's card while B stays visibly
queued with its own provider, then B runs against the new roster.

Verification at the code head, using existing locked dependencies:

```text
bun test packages/renderer/src/contexts/RegionView.test.tsx packages/kit/src/view.test.tsx
68 pass, 0 fail, 360 assertions

bun run check-types
pass: core, UI and examples TypeScript projects

bun run check-deps
pass: architecture boundaries and daemon runtime ownership

git diff --check
pass
```

No new browser capture was made for the queued state. The source-matched
interaction test checks its visible text, disabled press and retained provider
through the real RegionView/RegionIntake runtime.

ID: SAFE-08
Status: done
Type: bug
Created: 2026-11-27
Project: upkeep
Blocked by: nothing; ruled "Both now, then 0.1.10" (FD-R43, FD-R45)
Spec: [Safety on any machine: a map](../safety-on-any-machine-map.md)

# A role finds its program on any machine it runs on, the Safety reviewer included

**Why**: On 27 November, with Tend 0.1.9 on the Mac and on dev-brian, a Gardener on dev-brian had every call refused: "No reviewer could be started…". An Accounts map never looks at the machine, and only cards joined by arrows from "Starts here" are tried, so a card for the devbox's program was never tried. A Builder started there on the garden's fallbacks is refused the same way. Brian: "we should be able to setup safety on any machine", then "that's confusing, map to fix it".

**What**: Ruled "A card there is enough". On a machine where no joined card runs, the first card of the serving map that does run there starts the role. Each card shows its machine. A machine where no card of the map runs has Safety off there and Settings says so, per machine. The refusal names the machine and the role in words a person reads, never `local` or `safety-reviewer`.

**How it is proved**: A test in which a map holds one card per machine, unjoined, and the role starts on each machine's own card; a test that a machine with no card has Safety off and says so; on the installed build, the Gardener on dev-brian draws on its board with a reviewer started on dev-brian.

**Ref**: the map's sections 2, 4 and 5; `apps/daemon/src/models/index.ts`, `routing.ts`, `packages/programs/src/entries.ts`, `apps/app/src/settings/safety-row.tsx`.

## Comments

2026-11-28: built and reviewed on `brian/frame-joined`, whole suite green on the join; waits for the look on the installed 0.1.10 (Mac and dev-brian).

2026-11-28: proved on the installed 0.1.10+8a358415cfff, Mac and dev-brian. With the card `claude-code-dev-brian` in the map and no arrow to it, a Gardener's call on dev-brian was checked by a reviewer started on dev-brian (it shows as Heath under the Gardener) and ran with no press from the person. Settings › Home and gardens › Safety reads "On Home's machine the reviewer runs on claude-code." and "On dev-brian the reviewer runs on claude-code-dev-brian." Not seen live: a machine with no card.

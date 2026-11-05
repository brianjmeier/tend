# UPK-357 — When merge rules draft a PR or mark it ready, the PR gets a comment saying why and what releases it

ID: UPK-357
Status: done
Type: bug
Created: 2026-11-05
Project: upkeep

## Why

On 3 Nov the PRs station drafted #4106 for the merge rule "merges after #4102" and left no comment. GitHub showed only a ConvertToDraftEvent under Brian's token; the reason lived only in the station's lease feed and lease book. People and agents reading the PR could not tell that the station drafted it, why, who set the rule, or what would release it, and agents gave wrong answers as a result (report R-484). `keptOne` in `stations/prs/merge-rules.ts` wrote the draft, ready and auto-merge changes and fed only the lease feed; rule changes were recorded only in the lease book.

## What

- Each draft or ready that `keptOne` writes for merge rules posts one plain PR comment through the same post-once path and marker style as the handback note (`<!-- tend:merge-rules id=… -->`). The id comes from the PR, its head, the write and the unmet set, so a repeated pass or a reload never posts it twice.
  - Draft: Tend's PRs station moved the PR to draft; each unmet rule with what it waits on (`merges after #4102 (#4102 is open)`); who set it (the session's callsign while Tend still knows it, else "a Tend session"; Brian; or the PRs station) and when the rules were set, from the lease feed; and what releases it ("It goes back to ready once #4102 merges.").
  - Ready: every merge rule holds now and the PR is back to ready.
  - Auto-merge on and off post nothing.
- Setting rules through `actions.prs.mergeRules` posts one note: what was added, cleared or replaced, who changed it, and what the PR now waits on ("It has no merge rules now." after a full clear).
- The wording comes from tables keyed by the write, the rule kind and the change. No status, no description banner; nothing a CI job or merge gate reads.
- A failed post is logged through the station's warn line and leaves the draft or ready write standing.
- `lanes.ts` now owns `noteMarker` and `postOnce`, shared by the store's notes and the merge-rule notes. `stations/prs/README.md` describes the notes.

Out of scope: back-filling notes on PRs drafted before this landed (#4106, #3956, #4108).

## Comments

- Tests: `stations/prs/merge-rules.test.ts` ("each merge-rule move leaves a note on the PR": one draft note naming the rule, #4107's state, the setter's callsign and what releases it; an unknown setter named "a Tend session"; repeated passes post nothing, then one back-to-ready note once #4107 merges; auto-merge off/on post nothing; add, replace and clear each post one note; a refused post leaves the draft standing and logs; no status, banner or body write).
- Landed in the commit that carries this ticket (trailer `R-484 · UPK-357`).

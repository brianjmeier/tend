# UPK-116 — Gates are locks: a gated PR stays a draft and does not merge

ID: UPK-116
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

Report R-159 (report 89), slice 2 of 4, on top of the PR lease (UPK-103). A gate lived in a brief, so nothing held it. #4058 merged 7 minutes after `/preview`, before its attack round ran. Sandy-bear's "keep drafts" failed when 8 stacked PRs left draft, and its re-draft request was refused (report 87).

## What

- A gate is `{name, until, setBy, at}` on the lease. `until` is one of:
  - a file under the Workers state directory: `{kind: "file", pattern: "handoffs/the-6234/attack-*.md"}`, where only the file name may hold a `*`;
  - a named check passing at the head: `{kind: "check", name}`.
- `actions.prs.setGate({ pr, name, file | check })` can be called by the lease holder or Brian; another session is refused, naming the holder. A session replaces only a gate it set; Brian replaces any. `actions.prs.liftGate({ pr, name })` is Brian's alone.
- While any gate is open, the PRs station keeps the PR a draft with auto-merge off:
  - each read re-applies both if they drifted;
  - each revert is fed as `prs draft (gate <name>)` or `prs auto-merge off (gate <name>)`.
- Refusals name the gate, what it waits for, and how Brian lifts it:
  - the requeue lane waits on `isUngated`, and the ready step skips a gated PR;
  - the guarded auto-merge-on and ready writes;
  - the `merge` action, unless it is `auto: false`.
- A gate lifts when its file exists or its check passes. The lift is fed as `prs gate <name> lifted`, and the holder is told. A lift Brian presses is fed under `brian`.
- `lib/pr-gates.ts` holds the tables: drift rows, lifting, and pattern checks.

## Comments

- Landed in the commit `feat(prs): gates are locks — a gated PR stays a draft and does not merge`.
- Tests:
  - `lib/pr-gates.test.ts` (5): drift rows, the refusal wording, replace and lift, met gates fed as no new work, plain patterns.
  - `stations/prs/gates.test.ts` (6), in the prs testing world. The #4058 scenario runs end to end:
    1. undrafting and auto-merge on are reverted and fed;
    2. auto-merge is refused by the gate's name for the holder and for Brian;
    3. filing `attack-preview-1.md` lifts the gate;
    4. auto-merge then goes through.
    The other six cover: requeue leaves a gated PR's auto-merge off; who sets a gate; a holder cannot replace Brian's gate by name, only its own; a check gate lifting on its check; Brian's fed lift; a bad pattern refused.
  - `stations/prs/writes.test.ts`: `merge` and `merge auto` on a gated PR are refused by the gate's name with no write, and `auto: false` still goes through.
  - `ui-actions-agent-callable.test.ts`:
    - exempts `setGate` from the lead's presses, as a lease holder's own act;
    - lists `liftGate` as Brian's alone, since an agent waiting on a gate must never lift it.
- The commit security review found that a holder could weaken Brian's gate by setting one with the same name, such as a check that already passes. Fixed: `gateReplaceRefusal` in `lib/pr-gates.ts`.
- `facts.ts` reads `passedChecks` inside `ciFactsOf` (fb4db65's one owner of check state): the latest run of each check that passed.
- Gates run at load 35–54: `check-types`, `check-deps`, `check-station-rules`, the prs suites (2,035), lib + safety + ui-actions (1,201), and the repo-wide station-source list.
  - `properties.test.ts`'s `beforeAll` exceeds 120s at load 47, as on the baseline (UPK-103).
  - `check-station-rules.test.ts` passes 46/46 with `--timeout 120000`. Bun's 5s default times out at this load.
  - `tooling/station-rules/prs-soundness.test.ts` and `prs-trace.test.ts` time out at its own 120s limit at load ~50, on the clean baseline too: 44s CPU on the baseline against 47s here, at 16–25% CPU share.
- No daemon or protocol change: reload.
- Follow-up commit `fix(prs): a gate replaced while it was checked is not lifted`. The push's security review found two problems:
  - A gate met and then replaced under the same name before the lift was written dropped the new gate. A met gate is now matched by name, time set and condition.
  - A check gate trusts a check by its name, so a PR's own workflow can post a passing check with that name. A file gate trusts any agent able to write under the Workers state directory in the same way. Both are left as they are: gates stop drift like #4058's undrafting, not a holder forging its own evidence. A gate that must resist that is Brian's to lift (`liftGate`), or needs a check tied to the base branch's required checks; that is a later ticket if one is wanted.

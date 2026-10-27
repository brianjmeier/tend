# UPK-143 — A PRs press that worked on GitHub reports success when its follow-up mail fails

ID: UPK-143
Status: done
Type: bug
Created: 2026-10-27
Project: upkeep

## Why

R-225 (report 103). The PRs lead pressed set-draft (#3995, ready) and auto-merge (#3995, on). Both took effect on GitHub, but both presses returned `sessions.send.requestId: Letters, digits, dot, dash and underscore, at most 128 characters`. The lease holder's tell after the write (`leases.ts`) built its request id as `lease-wrote-${pr}-${what}-${at}`; `at` is an ISO time, and its `:` is outside the allowed id characters. That tell had no `.catch`, so its refusal failed the press after the write had happened, and the holder never heard of it. The release grant tell and the keeper's decision tell (`pr-keeper.ts`, also built from an ISO time) had the same id fault.

## What

- `lib/request-id.ts` adds `requestIdFrom(...parts)`: parts joined with `-`, any character outside `[A-Za-z0-9._-]` becomes `-`, and an id over 128 characters keeps a prefix plus a 64-bit FNV-1a hash of the input, so it stays unique and the same input always gives the same id. It is browser-safe (no Node builtins), since the visual harness bundles station lib code.
- Every built request id in the PRs station uses it: lease ask, wrote, granted, gate-lifted, asked, contest (`leases.ts`); lease wrote and moved (`pr-leases.ts`); restack (`pr-restacks.ts`); decided (`pr-keeper.ts`); lead watch (`lead-watch.ts`).
- A tell after a successful write never fails the press: the holder tell after a draft, ready or auto-merge write, and the grant tell after a release, catch and warn with the reason, like the other tells.

## Comments

- Tests:
  - `lib/request-id.test.ts`: an ISO time becomes a valid id; an id over 128 characters is cut to 128 or less and two long inputs stay different; the same input gives the same id.
  - The PRs test harness's `send` and `wakeKeeper` now refuse ids outside `REQUEST_ID_PATTERN`, as the daemon does; `lead-watch.test.ts`'s `send` does too. With it, the ready and auto-merge presses on a Worker-held PR rejected before the fix and resolve after, the keeper tests caught the `lease-decided` id, and the release test caught the grant id.
  - `leases.test.ts`: a ready press whose holder tell is refused still succeeds, and the refusal is warned.
- Size: reload. Station code only.
- Commit: see `fix(prs): a press that worked on GitHub reports success when its follow-up mail fails`.

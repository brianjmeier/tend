# UPK-146 — A garbled GitHub reply shrinks the PRs page instead of failing the pass

ID: UPK-146
Status: done
Type: bug
Created: 2026-10-27
Project: upkeep

## Why

R-229 (report 123). The PRs loop on the devbox now and then failed a whole pass with `gh exited with status 1. invalid character ' ' in string escape code` (22 Oct 10:59, 27 Oct 15:55). That is gh's Go JSON decoder failing on a garbled or cut-off GraphQL reply; the next pass read fine. `store.ts` `GITHUB_TIMEOUT` already treated a cut-off reply (`unexpected end of json input`, `unexpected eof`) as a GitHub timeout, so `readPage` halved the page and retried, but Go's `invalid character …` decode messages were missing, so the error escaped and failed the loop.

## What

- `GITHUB_TIMEOUT` in `examples/stations/brian/stations/prs/store.ts` also matches `invalid character .* (looking for|after|in string)`, covering Go's decode failures such as `in string escape code`. `readPage` halves and retries as for a cut-off reply.

## Comments

- Tests (`stations/prs/pagination.test.ts`): a read that fails once with the garbled-escape message succeeds with the page halved (25, then 12); failed before the fix. A `Could not resolve to a Repository` failure still fails the read without halving.
- Size: reload. Station code only.
- Commit: see `fix(prs): a garbled GitHub reply shrinks the page instead of failing the pass`.

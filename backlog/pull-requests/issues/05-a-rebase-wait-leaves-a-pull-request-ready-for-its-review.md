ID: PULL-5
Status: landed
Landed: 46b3350d7
Type: bug
Created: 2026-12-24
Project: pull-requests
Reports: 9d9bbd1bdba94fb0b0091033ee4744d34fbb2ff80e5a8edc77f7be95ed2899f5, c64316a2888f7c7edbb2b06a1bb5603f8787948012b524032cc23c68fe5f099f

# A wait on another pull request leaves a pull request ready while it waits for a person's review

**Why**: A pull request that must rebase only after another one lands says so
with `pr.waitFor`. Every wait but a review wait moves it to draft
(`keepsDraft` in `toolkits/pr/blocks.ts`, used by `toolkits/pr/owed.ts`), even
when a review wait stands beside it. A draft tells the reviewer not to read
it, and that review is what the pull request needs meanwhile. So a Fixer left
the wait unrecorded, and Tend kept reminding it of a rebase it could not do
yet.

**What**:

- A wait on another pull request excuses the rebase and keeps the pull
  request from merging, and while a review wait also stands it stays ready
  for review.

**How to verify**:

- A ready pull request waiting for a person's review, then also waiting on
  another pull request: it stays ready, cannot merge, and the rebase is no
  longer owed.
- The same wait with no review wait still makes it a draft, as today.

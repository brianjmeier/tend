ID: CONTRIB-6
Status: backlog
Landed:
Type: task
Created: 2026-12-25
Project: contributing

# The release tooling's tests are fast by design

**Why**: Two tests of the release tooling take 4 to 7 seconds alone, over
the rule of 2, and time out on a busy machine. "The steps themselves publish
a whole candidate" in `tooling/release/delivery.test.ts` runs every step of
the workflow in a real shell four times, one after another. "A patch that no
longer applies" in `tooling/release/nixpkgs.test.ts` starts the whole
program twice on real Git repositories that are built up again for each
test.

**What**:

- What each case decides is asked of the function that decides it. The whole
  program runs once, to show that its parts are joined.
- Git repositories the tests need are built once and copied, or replaced by
  the injected one where Git itself isn't the subject.
- No limit is raised, and no case is dropped or weakened.

**How to verify**:

- Each test in both files takes under a second alone, and passes at a
  machine load of 50.
- Each case still fails when what it covers is broken: a file that differs
  before or after the upload publishes nothing, and a patch that no longer
  applies asks GitHub for nothing.

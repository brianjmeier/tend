ID: OWN-1
Status: ready-for-agent
Type: task
Created: 2026-12-16
Project: own-toolkits

# One owner per toolkit: what is generic ships in Tend, a person's folder only configures it

**Why**: An audit on 16 December found that a person's folder was copies of
`tests/own` examples (reviewers, step-back, upkeep), patched by hand and
moved forward by a three-way merge at each install. Copies drift. The
follow-ups example was never copied at all, so a behavior its owner
believed was running never ran. Some toolkits and roles are personal and
some are generic parts of Tend; they need a clear split so that generic
ones stay up to date for everyone, personal flows do not leak into generic
code, and each has one source of truth.

**Rulings (16 Dec)**:

- Generic ships, personal configures. Anything generic moves into Tend's
  `roles/` and `toolkits/` and loads by name. A person's folder keeps only
  what is theirs and changes shipped code through settings and skills,
  never by copying it. `tests/own` keeps only demos that test the SDK.
- The split:
  - Ships in Tend: `reviewers`, `review-approval` and `draft-checks`
    (reviewing other people's pull requests), `step-back`, `slack`, the
    `agent` role, and `follow-ups` (built on 16 Dec).
  - Stays in a person's folder: a flow for their own backlog, such as
    `upkeep` and its roles, plus their settings, skill text and repository
    names.
- Three guards, all of them:
  - **No copies.** A check in a person's folder fails when a toolkit or
    role id matches one Tend ships, or a file matches a Tend file.
  - **No personal words.** `check-tree` fails when shipped roles, toolkits
    or skills name a person, a login, a private repository, or a Slack or
    Linear id, the way it already bans the word station.
  - **Examples are never copied.** The `tests/own` README stops telling
    anyone to copy a folder. Every useful example ships, and the rest are
    marked as SDK demos.
- When: in its own session, after the work in flight ships, so the moves do
  not collide with it.

**What**:

- Each generic toolkit and role from a person's folder lands in
  `toolkits/` or `roles/`. Its personal hunks become settings or skills in
  that folder. Its copy in the folder and in `tests/own` is deleted in the
  same change.
- `tests/own` holds only SDK demos. Its README says so and names the shipped
  toolkit for each situation it used to show.
- The two checks above run in `bun run check-tree` and in the folder's own
  test.
- The three-way merge that moved a person's folder forward at each install
  is retired.

**Done when**: a person's folder holds only their own flows and
configuration; every other toolkit or role they use loads from Tend by
name; both checks fail on a planted copy and a planted personal word;
`bun run test:landed` is green.

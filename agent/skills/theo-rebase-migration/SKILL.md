---
name: theo-rebase-migration
description: Rebase a Theo monorepo branch onto origin/main and fix migration conflicts. Handles the common case where a branch migration is backdated relative to main's latest — create a new forward migration, run supabase db reset + bun run db:migrate, and verify CI backdated/checksum checks pass locally. Use when rebasing a branch that adds a migration and main has since advanced.
---

# Theo Rebase + Migration Fix

Use this skill when rebasing a branch that includes a Supabase migration and
main has advanced past it, causing a backdated-migration CI failure or a
`.migrations-checksum` conflict.

## Step 1: Fetch and Rebase

```bash
git fetch origin
git rebase origin/main
```

If there is a conflict only in `packages/db/schema/.migrations-checksum`,
accept either side — you will regenerate it in Step 3.

```bash
# Take theirs (main's) as the base, then regenerate
git checkout --theirs packages/db/schema/.migrations-checksum
git add packages/db/schema/.migrations-checksum
git rebase --continue
```

## Step 2: Check for Backdated Migration

The CI backdated check rejects any migration file that is **newly Added** on
the branch but has a timestamp older than the latest migration already on
`origin/main`.

```bash
# What's the latest timestamp on main?
git ls-tree -r --name-only origin/main -- supabase/migrations \
  | grep -E '^supabase/migrations/[0-9]{14}_.+\.sql$' \
  | xargs -n1 basename \
  | grep -oE '^[0-9]{14}' \
  | sort | tail -1

# What new migration files does this branch add?
git diff --name-only --diff-filter=A origin/main...HEAD -- 'supabase/migrations/*.sql'
```

If any new migration's 14-digit timestamp is **less than** the latest main
timestamp, it is backdated and will fail CI. Fix it:

```bash
# 1. Generate a fresh forward migration file (Supabase CLI timestamps in UTC)
bun run db:migration:new <same-or-similar-name>
# → creates supabase/migrations/<NEW_TS>_<name>.sql

# 2. Copy the SQL content from the old file to the new file
cp supabase/migrations/<OLD_TS>_<old-name>.sql supabase/migrations/<NEW_TS>_<name>.sql

# 3. Remove the old backdated file
git rm supabase/migrations/<OLD_TS>_<old-name>.sql

# 4. Stage the new file
git add supabase/migrations/<NEW_TS>_<name>.sql
```

> **Note:** `bun run db:migration:new` calls `supabase migration new` which
> generates the correct UTC timestamp automatically. Do not hand-type timestamps.

## Step 3: Reset DB and Regenerate Codegen

Always use `supabase db reset` (not `supabase start`) to get a clean state.
`supabase start` restores from the Docker volume and can contain stale tables
from other branches, causing spurious codegen drift.

```bash
supabase db reset          # applies all migrations from scratch
bun run db:migrate         # runs migrations + codegen + writes .migrations-checksum
```

`bun run db:migrate` does both:
- Runs the Kysely migration runner (idempotent — skips already-applied)
- Generates TypeScript types and Zod schemas into `packages/db/schema/*/generated/`
- Writes `packages/db/schema/.migrations-checksum`

## Step 4: Verify CI Checks Pass Locally

There are no package.json wrappers for these; run the checks inline.

### Backdated migration check

```bash
NEW_MIGRATIONS=$(git diff --name-only --diff-filter=A origin/main...HEAD \
  -- 'supabase/migrations/*.sql')
LATEST_MAIN_TS=$(git ls-tree -r --name-only origin/main -- supabase/migrations \
  | grep -E '^supabase/migrations/[0-9]{14}_.+\.sql$' \
  | xargs -n1 basename | grep -oE '^[0-9]{14}' | sort | tail -1)

echo "New migrations: ${NEW_MIGRATIONS:-<none>}"
echo "Latest main ts: $LATEST_MAIN_TS"

while IFS= read -r filepath; do
  ts=$(basename "$filepath" | grep -oE '^[0-9]{14}')
  [ "$ts" -lt "$LATEST_MAIN_TS" ] \
    && echo "❌ BACKDATED: $filepath" \
    || echo "✅ OK: $filepath"
done <<< "$NEW_MIGRATIONS"
```

Expected: all migrations print `✅ OK` or `<none>` (git detected a rename,
which is also fine — CI's `--diff-filter=A` won't flag renames).

### Codegen in-sync check

```bash
CHANGED=$(git diff --name-only \
  packages/db/schema/types/generated/ \
  packages/db/schema/zod/generated/ \
  packages/db/schema/.migrations-checksum)
UNTRACKED=$(git ls-files --others --exclude-standard \
  packages/db/schema/types/generated/ \
  packages/db/schema/zod/generated/)

[ -z "$CHANGED$UNTRACKED" ] \
  && echo "✅ Generated files in sync" \
  || { echo "❌ Out of sync:"; echo "$CHANGED$UNTRACKED"; }
```

Expected: `✅ Generated files in sync`

## Step 5: Commit and Push

Stage and commit any updated generated files and the migration rename:

```bash
git add packages/db/schema/.migrations-checksum \
        packages/db/schema/types/generated/ \
        packages/db/schema/zod/generated/ \
        supabase/migrations/
git status   # confirm only expected files
```

If the rename lands as a standalone fixup commit rather than squashed into the
original migration commit, that is fine — the CI checks compare the final tree
state, not individual commits.

```bash
git push --force-with-lease
```

## Common Failure Modes

| Symptom | Fix |
|---------|-----|
| `supabase db reset` picks up extra tables | The Docker volume has stale state from another branch — `supabase db reset` rebuilds from SQL; this is expected, not a bug |
| Autosquash rebase hits rename/rename conflict | The original migration was renamed more than once across commits; skip `--autosquash` and commit the fixup at the branch tip instead |
| CI still flags the migration as backdated | The changes are unstaged or uncommitted — `git diff --diff-filter=A origin/main...HEAD` reads committed history |
| Codegen check fails with extra files | Another branch's tables leaked via `supabase start`; run `supabase db reset` again then `bun run db:migrate` |

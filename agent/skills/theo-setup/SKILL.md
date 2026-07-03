---
name: theo-setup
description: Set up a Theo monorepo clone for local development. Use when initializing, repairing, or verifying the local Theo dev environment including Supabase, secrets, and dependencies.
allowed-tools: read bash
---

# Theo Monorepo Setup

Use this skill to set up or repair a Theo monorepo clone for local development.

## Automatic Session Isolation

Assume session hooks usually handle most setup automatically. Only do manual setup if this clone is new or broken.

## Prerequisites

Verify the presence of the needed tools first:
- Bun
- Supabase CLI
- Docker
- Google Cloud SDK (`gcloud auth login` if needed)
- Git LFS

If something is missing, suggest `nix develop` or `nix-shell -p <package>`.

## First-Time Clone Setup

For a fresh clone:
```bash
bun install
```

If manual setup is needed, run only the necessary steps:
```bash
bun run db:start
./scripts/pull-secrets.sh pred-eng local
./scripts/pull-secrets.sh dashboard local
bun run db:seed
bun run gcs:start
```

## Verify Environment

Run the local environment verification command documented by the active Theo clone. Prefer checked-in scripts or explicit Bun commands over legacy Pi-only tools.

If it fails, re-sync with:
```bash
bun run db:setup-env
./scripts/pull-secrets.sh pred-eng local
./scripts/pull-secrets.sh dashboard local
```

## Troubleshooting

- orphaned containers: `docker ps --format '{{.Names}}' | grep supabase | sort`
- port conflicts: `lsof -iTCP -sTCP:LISTEN -P | grep -E '543[0-9]{2}'`
- session metadata: check `/tmp/theo-session-*.meta`

Be concise. Explain what you are about to do before doing it.

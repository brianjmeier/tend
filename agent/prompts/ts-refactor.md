---
description: Semantic TypeScript refactoring using the ts-refactor CLI
---
Perform a semantic TypeScript refactor using the repo's ts-refactor CLI.

CLI location:
```bash
bun /home/brian_theoai_ai/beehive/repo_ai-sharing/main/brian-setup/tools/ts-refactor/cli.ts
```

If LSP-like tooling is available, use it first to understand the symbol. Otherwise use `rg`, `grep`, `read`, and nearby imports/definitions to confirm the target.

Supported workflows:
- rename symbol
- rename by line/column
- move file
- list references
- diagnostics

## Rules
- always dry-run first for rename and move
- always run diagnostics after applying
- keep one refactor per commit when practical
- if diagnostics fail after the refactor, investigate and fix before declaring done

## Typical commands
```bash
bun /home/brian_theoai_ai/beehive/repo_ai-sharing/main/brian-setup/tools/ts-refactor/cli.ts rename --file <path> --to <newName> --symbol <name> --dry-run --tsconfig <tsconfig>
bun /home/brian_theoai_ai/beehive/repo_ai-sharing/main/brian-setup/tools/ts-refactor/cli.ts rename --file <path> --to <newName> --symbol <name> --tsconfig <tsconfig>
bun /home/brian_theoai_ai/beehive/repo_ai-sharing/main/brian-setup/tools/ts-refactor/cli.ts move --file <path> --to <newPath> --dry-run --tsconfig <tsconfig>
bun /home/brian_theoai_ai/beehive/repo_ai-sharing/main/brian-setup/tools/ts-refactor/cli.ts references --file <path> --symbol <name> --tsconfig <tsconfig>
bun /home/brian_theoai_ai/beehive/repo_ai-sharing/main/brian-setup/tools/ts-refactor/cli.ts diagnostics --tsconfig <tsconfig>
```

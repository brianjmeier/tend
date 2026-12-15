ID: REV-10
Status: done
Landed: 2bdf159d4a993a9b8dfd9eccbea520c2090a3b78
Type: bug
Created: 2026-12-04
Project: upkeep
Spec: [Review of 4 December 2026](../README.md)

# Claude Code refuses the root as a Tendy's folder, as the other programs do

**Why**: `plainFolder` in `packages/programs/src/claude-code/launch.ts` accepts `/`, where the Codex, OpenCode and Pi adapters refuse it; their overlap messages differ too. Found by the simplify pass.

**What**: Claude Code shares the others' folder checks in `packages/programs/src/launch-refusals.ts`.

**How it is proved**: The adapter contract case for `/` on all four programs.

**Ref**: Simplify pass, packages/programs.

## Comments

ID: STORE-2
Status: done
Landed: 54bd43da9
Type: bug
Created: 2026-12-23
Project: stores

# The Nix check of a release works from any folder

**Why**: `tooling/release/linux-runtime.ts` puts a path into a Nix expression
without quotes, so the check fails in a folder with a space in its name.

**What**: The path is quoted and escaped.

**How to verify**: run its tests from a folder with a space, quotes and a dollar sign in its
name.

ID: SAFE-11
Status: needs-triage
Status was: todo
Type: feature
Created: 2026-11-30
Project: safety-databases
Spec: [Safety and Databases: what the old app had and the new lacks](../gaps.md)

# A credentials module like the one before Gardens

**Why**: 30 Nov: "we should also bring back a credentials module we had on the before Gardens version to safely save things like cc tokens, mcp tokens, gcloud tokens of the ask_gcloud tool. check all that". The old app had named credentials a station declared and he entered, owner-only on disk, read only by what declared them, with one writer for a rotating one, and a tool by which an agent asked for cloud access for a stated task and gave it back. Today a secret store holds toolkit keys and MCP sign-ins, and nothing asks for cloud access.

**What**: First a read (`credentials-READ.md` beside the worktrees): old against new, one row per kind of secret (a program account's sign-in, Pi's key, an MCP sign-in, a toolkit's key, cloud access for a task, the phone's pairing, the link between machines), what was lost, and the smallest way back in slices. He rules on the read. Then the build, under two rules already his: everything the page can do is a tool an agent can be given, and an agent sees a secret's value only where his rule says that tool may.

**How it is proved**: Written with the build's slices, after his ruling on the read.

**Ref**: FD-R247. Old code on `backup/main-before-gardens`: `apps/daemon/src/stations/station-credentials.ts`, `packages/renderer/src/shell/CredentialSettings.tsx`. Related: GDN-12 (an agent sets up an MCP server), AFTER-110 (signing an account in from Settings).

## Comments

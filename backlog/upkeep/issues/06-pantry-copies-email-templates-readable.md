# UPK-06 — Pantry copies email templates readable, so Kong serves them and GoTrue sends the repo's emails

ID: UPK-06
Status: done
Type: bug
Created: 2026-10-22
Project: upkeep

## Why

Templates named by `content_path` were copied at mode 0600 under 0700 folders:
Workers clones use umask 077, `cp` keeps the mode, and `copyContentFiles`
created the parents with `mode: 0o700`. Kong (uid 100) got EACCES, so
`/email/*.html` returned 403 and GoTrue fell back to its stock emails
(reports R-38, R-55, R-69; report 34 on dev-brian).

## What

`copyContentFiles` in `stations/pantry/kinds/supabase.ts` now creates each
folder between the workdir and the template with mode 0755 and chmods it
(mkdir's mode is masked by the umask), and chmods each copied file to 0644.
The workdir itself stays 0700, because Docker mounts the file directly.

The smoke (`stations/pantry/smoke.ts`) now checks on the auth lease that Kong
serves every `[auth.email.template.<name>]` that has a `content_path`. The spec
asked for `GET <apiUrl>/email/<name>.html`, but the public API port does not
route `/email` (it answered 404). The CLI serves templates on Kong's internal
port 8088, where GoTrue reads them, so the smoke runs `wget` there through
`docker exec supabase_kong_<project>`, the same probe the report used.

## Comments

Fixed by the commit containing this ticket, `fix(pantry): copy email templates
readable so Kong serves them` (station code; reload). Mirrored under
ai-sharing's `brian-setup/tend/contexts/pantry/`.

Red: the new `kinds/supabase.test.ts` case read 0o600 for a template written at
0o600. Green: 29 passed in `kinds/supabase.test.ts`. The smoke against a
`supabase init` project with a 0600 template under umask 077 served
`/email/recovery.html` on the auth lease. On macOS, Docker Desktop's file
sharing ignores host modes, so the smoke served it even without the fix; the
403 reproduces only on Linux hosts like dev-brian, where the unit test is the
proof. `bun install --frozen-lockfile`, `bun run check-types` and
`bun run check-deps` passed.

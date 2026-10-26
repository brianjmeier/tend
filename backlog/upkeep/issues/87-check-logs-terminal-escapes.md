# UPK-87 — checkLogs reads CI logs that hold terminal color codes, and strips them

ID: UPK-87
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

Report R-149 (report 84). `actions.prs.checkLogs` failed on the devbox for every CI log holding ANSI color codes: "GitHub refused to read the log of call-ci / unit-tests on #3889: the response contains terminal escape sequences; pass --allow-escape-sequences to output it anyway". It failed on pulumi-preview on #4084 and twice on #3889, so the PRs station could not read the failure at all.

The devbox has gh 2.100.0, which refuses to print terminal escape sequences unless `--allow-escape-sequences` is passed. `reads.ts` ran `gh api repos/<repo>/actions/jobs/<id>/logs` without it, and `plainly()` turned the refusal into a thrown error. Older gh does not know the flag.

## What

- `examples/stations/brian/stations/prs/reads.ts`: one helper, `jobLog`, reads the log with `--allow-escape-sequences`; when gh answers that the flag is unknown, it asks once more without it.
- The log text has CSI, OSC and other ESC sequences stripped before it is split into lines, so agents get plain text and `##[error]` matching works on colored lines.

## Comments

- Tests in `reads.test.ts`: gh's escape-sequence refusal no longer reaches the caller; a gh that rejects the flag as unknown is asked again without it; `\x1b[31m##[error]boom\x1b[0m` comes back as `##[error]boom` and is the last error line. All three failed before the fix.
- Landed in the commit that adds this ticket. Size: reload.

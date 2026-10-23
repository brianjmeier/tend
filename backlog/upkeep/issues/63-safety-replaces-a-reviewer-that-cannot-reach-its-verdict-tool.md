# UPK-63 — A Safety reviewer that cannot reach its verdict tool is replaced at once, not left to time out every check after 30 minutes

ID: UPK-63
Status: done
Type: bug
Created: 2026-10-23
Project: upkeep

## Why

R-120 (report 75): on the devbox, lucky-finch's Safety reviewer (a Pi
conversation revived after a restart) came back without Tend's tools. For
thirteen checks it decided "Allow" and then wrote "Verdict channel still
unreachable". No verdict ever arrived, so each check waited the full 1800 s and
ended as PERMISSION_CHECKER_UNAVAILABLE. That blocked the PR #4062 work for
hours. `failureOf` (`examples/stations/brian/stations/safety/reviewer.ts`)
caught only a failed or exited reviewer. A reviewer whose turn ended without a
verdict counted as still working.

## What

- A reviewer that is alive, idle after an ended turn, still owes a verdict, and
  shows the same conversation revision across two passes at least 20 s apart
  ended its turn without a verdict. It is deleted, and a fresh reviewer for the
  same session is spawned with every check it held.
- If that replacement also ends its turn without a verdict, its checks are
  refused at once with "The Safety reviewer could not deliver a verdict.". The
  restart wait applies, and Safety files one Tend report through
  `tend.reports.file`, which reaches the keeper and Brian. It files again only
  after a verdict from that session's reviewer has been heard.
- Startup probe: a reviewer started ahead of checks (the `gated` hook) gets a
  ready check, `ready-<session>`, and has to answer it through the verdict
  tool. One that cannot is replaced the same way before any check reaches it.
  A revived reviewer is probed by the held checks it is re-asked.
- Tests in `reviewer.test.ts`, "a reviewer whose turn ends without a verdict":
  (a) replacement takes check X; a turn still settling or moving on is not
  judged. (b) A second silent reviewer refuses X at once and files one report.
  (c) A reviewer that answers is never replaced. (d) The probe replaces a
  reviewer without the tool before it gets a check, and keeps one that answers.

Cause 1, why the revived Pi lacked Tend's tools, is daemon code (install
size), so it is not part of this ticket. `agents/pi-extension.ts` registers
the `tend` MCP server only after a `refreshModelListings` wait of up to 10 s.
Pi reports an MCP or extension failure only as `extension_error` or
`ui.notify` frames, and `pi-transport.ts` drops those. A `then:"words"` revive
prompts before the server is registered. This was found by reading the code
and not reproduced on the devbox. It went back to the keeper in a hold.

## Comments

- Landed in the commit that adds this ticket (`fix(safety): …`). Size: reload.

# UPK-195 — Pi gets Tend's presence like every other program, so its workers give files with files.give instead of pointing at a path on their machine

ID: UPK-195
Status: done
Type: bug
Created: 2026-10-27
Project: upkeep

## Why

R-266 (report 153). gilded-egret, a Pi worker on dev-brian, built an HTML review for Brian. When a Linear upload was refused, it told him to "drag `~/tend-share/data-ingestion-review.html`", which is a path on the devbox that he can't reach from his Mac. It never called files.give. Codex, OpenCode and Claude Code launch with Tend's presence (GIVE_FILES, the code.save line, the paste-block line). Pi launched with only the tend skill, and its codemode extension doesn't show the model MCP server instructions, so Pi workers never saw any of it.

## What

- Pi launches with `presenceFor(PI_CODE_MODE)`: `pi()` declares a `tend-pi.md` launch file, and its command appends it with `--append-system-prompt <prepared path>`. Pi reads that path's contents. Like Claude Code, `pi()` refuses a launch that has no prepared presence file, and refuses an extension named `tend-pi.md`.
- GIVE_FILES names the trigger the worker missed: "Whenever you would point the person at a file you made or a path on your machine, give it with files.give instead: the person is not on your machine. Never ask them to scp or drag a path."
- A switch away from a legacy Pi record derives Pi's own env using the program's declared files plus the recorded ones, the same set revive fills in. Without this, a record from before this change would keep Pi's internal env as if the person had authored it.
- Tests: every shipped program's delivered launch guidance (Claude Code's appended file, Pi's appended file, OpenCode's instructions, Codex's developer instructions) contains GIVE_FILES and the code.save line. Pi's is exactly `presenceFor(PI_CODE_MODE)`. GIVE_FILES names the "path on your machine" trigger and "drag a path".

## Comments

- Landed in the commit that carries this ticket (fix(tend): Pi launches with Tend's presence, and files.give names the path-on-your-machine trigger).
- Size: install. Station code is unchanged: Brian's `inShell` wrapper spreads the program and passes its launch input through, so Pi's presence file reaches Pi on the devbox. The station tests that launch Pi (`brian/lib/shell-agent.test.ts`, `delivery-coordinator/station.test.ts`) now pass the files the program declares, which keeps them green both against the installed tend and against this one.

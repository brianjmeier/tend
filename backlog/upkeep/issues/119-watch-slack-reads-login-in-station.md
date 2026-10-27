# UPK-119 — watchSlack reads the Slack login in the station, not through a shell command Safety refuses

ID: UPK-119
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

R-175. Since the saved-code sync (SC-10, 43ff17c) sent every monitor `api.run` through Safety (`monitors/monitor-runner.ts` `admitCommand` → `permissions.judgeCommand`), every watchSlack monitor errored on its first command, `sh -c cat "$HOME/$0" .pi/agent/mcp-auth.json` ("Matched sh -c*"), and paused after three runs. The check read the login itself (`monitors/slack-watch.ts`), so Safety was asked to allow a shell and a credential read on an agent's behalf.

## What

- The station reads the Slack login where Pi keeps it (`slackTokenOf`, with `HOME` and a file read bound in `station.ts`) when the run starts, and hands the token to the check as the run's input (`api.input`). The check runs no command; it only calls `api.fetch` to slack.com. The token never enters the source, log, summary, data or mail.
- A missing or unreadable login fails the run with "Slack login not found where Pi keeps it (<path>)".
- The runner derives every Slack watch's check from its stored watch parameters, so watches saved before the change run the new check without being recreated.
- A Slack watch paused by exactly this refusal (`mcp-auth.json was refused`) runs again once, and its owner gets one line saying so; any other pause is left alone.

## Comments

- Landed in baead0d ("fix(workers): watchSlack reads the Slack login in the station"). Size: reload.
- This ticket file was committed empty with that fix; filled in afterwards.
- Follow-up fix "fix(workers): a Slack lookalike never runs its own code with the login": `add` cached the compiled form of the Worker's own source, while the runner handed the token to whatever ran. A monitor with a Slack watch's header and code of its own got the token on its second run. The runner now caches compiled checks by the exact source it runs, and `keep` is gone.

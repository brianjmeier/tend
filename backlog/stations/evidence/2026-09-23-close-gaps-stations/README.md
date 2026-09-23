# Closing proof — claude/close-gaps-stations, 2026-09-23

**Live** frames come from the real app. The daemon was started from this branch after the
`origin/main` merge, and the renderer ran through the live harness, with the scripted fake `pi`,
at 1440×900. `live-st19-fix-with-an-agent.webm` records the whole run, and `live-drive.log` holds
the driver's readings.

Two stations were used:

- **Fixable shells:** a copy of Shells that declares `pi()` and one setting. It is running, then
  broken with a syntax error.
- **never-ran:** a directory whose entry has a syntax error from its first line. It declares no
  settings and never evaluates, so it stays a `dir:never-ran` row.

| File | Item | What it shows |
|---|---|---|
| `live-01-st19-station-running.png` | — | Fixable shells, running. |
| `live-02-st19-build-failed-sparkles.png` | ST-19 | After the syntax error, the page's `Build failed` slot carries **Fix with an agent** with the sparkles glyph (`lucide-sparkles`), beside Retry. |
| `live-03-st19-repair-brief.png` | ST-19 | The press opens the repair conversation. Its first message is the daemon's sentence, then "The file that refused is …/tend.context.ts", the station's README and where to edit. |
| `live-04-st19-never-ran-page-sparkles.png` | ST-19 | The `dir:never-ran` page carries the same press. Before this branch's fix, a station with no settings had none. |
| `live-05-st19-settings-row-sparkles.png` | ST-19 | Settings › Stations: every failing row (Yours) carries the press. Before the fix these rows showed a plain banner. |
| `live-06-st19-never-ran-repair-brief.png` | ST-19 | The press from the Settings row opens the spawned repair. Before the fix it spawned the conversation but opened nothing. |
| `st11-station-code-one-screen-1440x2520.png` (+ `-dark`) | ST-11 | `packages/tend/src/context-config.ts` whole, all 118 lines, in Tend's own editor (`visual.html?state=station-code`). It was re-shot after the Inbox removal from main took the `inbox` key out. |

## Found while shooting it, fixed on this branch

1. **`stations.list` failed whole in the app.** The renderer's decoder knew no `switch` setting,
   and the shipped Workers declares two. Every station's Configure and Fix went missing (runbook
   §8 #1).
2. **The page's Fix was lent only to stations that declare settings.** A Yours row's build
   failure had no Fix at all, so AC1's syntax-error directory had no press.
3. **Settings' Fix opened nothing.** It resolved the new session from the roster, before the
   session was on the board.

# Day calendar authentication through a CLI

Day can leave Google OAuth to a CLI. Its trusted context calls a fixed Calendar command, parses JSON, and keeps its own meeting, AFK, and block rules. Tend core sees no Calendar fields.

```mermaid
flowchart LR
  Day[Day context] -->|read or confirmed write| CLI[gog CLI]
  CLI -->|OAuth token from Keychain| Google[Google Calendar API]
  Day --> Store[Day state and retry ledger]
```

| CLI | OAuth setup | Machine output | Fit for Day |
| --- | --- | --- | --- |
| [`gog`](https://github.com/openclaw/gogcli) | Browser consent and refresh token in macOS Keychain; needs a Google Cloud Desktop client JSON | `--json`, `--no-input`, `--readonly`, account selection, raw Discovery API calls | **Recommended**. Day can use the exact `events.list` response, including page and sync tokens, through a narrow command adapter. |
| [`gws`](https://github.com/googleworkspace/cli) | Guided `auth setup` with `gcloud`; still needs a Cloud project and Desktop OAuth client | Structured JSON and generated Calendar methods | Promising, but pre-1.0 and an [open raw Calendar scope issue](https://github.com/googleworkspace/cli/issues/861) affects the method Day needs. |
| [`gcalcli`](https://github.com/insanum/gcalcli) | Browser OAuth; [own Calendar API client required](https://github.com/insanum/gcalcli#initial-setup) | Primarily agenda-oriented commands | Less direct for Day's full event identity, pagination, and write receipts. |

**The remaining human setup:** A CLI does not remove Google's Cloud project and OAuth consent requirements. Brian chooses the Google account and supplies or creates a Desktop client JSON, then authorizes Calendar access in the browser. Day never reads a refresh token. No wrapper is installed or authenticated yet.

**Read path:** Day's [gog adapter](../../examples/contexts/brian/contexts/day/calendar/gog-provider.ts) fixes the executable, account, readonly flags, method, scope, and JSON parameters. The [Google event adapter](../../examples/contexts/brian/contexts/day/calendar/google-provider.ts) normalizes provider events. A bounded day-window pull avoids unbounded recurring-event expansion and does not use an incremental sync token. Day now offers an inline calendar picker, pulls the selected calendars on activation and explicit refresh, and limits routine pulls to one per two minutes. A local managed timer opens the 18-second prompt at a known meeting start between ticks.

**Write path:** A block edit first creates a durable calendar intent. The [gog writer](../../examples/contexts/brian/contexts/day/calendar/gog-writer.ts) uses a stable Google-safe event ID from the block ID, so retrying a cut, move, or drop addresses the same event in Day's configured calendar. A meeting move will require Brian's explicit confirmation before the wrapper writes to the meeting's source calendar.

**Connection status:** The shipped station has optional `googleAccount` and dedicated `calendarId` settings and uses managed CLI calls when configured. No `gog` installation, OAuth consent, Google account, or live API call has been performed. Brian still needs to choose the account and authorize the Desktop OAuth client before a real calendar can sync.

References: [gog quickstart](https://gogcli.sh/quickstart.html), [gog raw API command](https://github.com/openclaw/gogcli/blob/main/docs/commands/gog-api-call.md), [Google `events.list`](https://developers.google.com/workspace/calendar/api/v3/reference/events/list).

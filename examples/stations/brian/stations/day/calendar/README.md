# Day calendar connections

Day works with the `DayCalendar` port in `port.ts`. A station author can pass
any implementation through `calendarFor` in `createDayStation`. The port can
list calendar choices and return a complete bounded snapshot of timed meetings
and optional all-day events. Applying block writes is an optional port method
for a separately reviewed connector. The shipped station sets
`calendarMode: "read-only"`; its gog adapter exposes no write method. A
provider may keep a cursor; Day acknowledges it only after saving the snapshot.

For example, a copied `tend.station.ts` can import an authored connector:

```ts
import calendar from "./my-calendar"

export default createDayStation(profile, dayCoreSettingsOf(values, process.env), {
  now: Date.now,
  newId: () => `b-${crypto.randomUUID()}`,
  newGoalId: () => `g-${crypto.randomUUID()}`,
  ids: () => crypto.randomUUID(),
  environment: process.env,
  sleep: (ms) => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const result = new Promise<void>((resolve) => { timer = setTimeout(resolve, ms) })
    return { result, teardown: () => clearTimeout(timer) }
  },
  calendarFor: () => calendar,
  sweep: createReportSweep(),
})
```

`my-calendar` implements `DayCalendar` from `calendar/port.ts`; its own code
chooses how to authenticate and where to keep tokens. `dayCoreSettingsOf` omits
gog settings entirely. A connector that needs Tend's managed command runner
can be supplied as `calendarFor: (tend) => createMyCalendar(tend)`.
Day calls this factory with the current Tend handle; a connector can keep
durable cursors in its own store or use the port's acknowledged checkpoint.

`gog-station.ts` is the included read-only Google adapter. It owns the Google response
format and CLI reads; Day's clock, picker and AFK prompts do not
call `gog`. If the station runs on another machine, only that machine needs
the chosen adapter's executable and credentials. Browser authorization handoff
remains a separate acceptance item.

Day's **Sync Day now** press reads the selected calendars. Old queued writes
are retired into durable evidence and Log lines before replay; they never send
automatically if the station's mode changes later. Local block edits and undo
remain available and do not sync to Google. **Reload calendar list** only refreshes the picker choices. All-day
events appear as one collapsed row above the clock; expansion scrolls through
every title without growing the agenda. They never occupy a timed lane or start AFK.

An authored connector may expose `authorization: { label, begin, complete }`.
The user-only Day actions carry `begin()`'s short-lived browser URL to the
view, then pass the complete pasted redirect to `complete()` on Day's machine.
Neither value enters Day's store or draw. The included gog adapter uses gog's
read-only remote two-step PKCE flow; its OAuth client, state and tokens stay in gog's
home on the machine hosting Day. The station gives the same optional
`GOG_CLIENT` and `GOG_HOME` to authorization, list and read commands.
A connector without `authorization` has no connection section in the picker.
The shipped gog adapter has no write method, and Day's read-only mode retires
old queued changes before any provider call. Live consent still needs C7 QA.

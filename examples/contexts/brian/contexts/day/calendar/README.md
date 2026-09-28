# Day calendar connections

Day works with the `DayCalendar` port in `port.ts`. A station author can pass
any implementation through `calendarFor` in `createDayContext`. The port can
list calendar choices, returns a complete bounded snapshot of timed meetings
and optional all-day events, and applies
Day's durable block writes. It may keep a provider cursor; Day acknowledges
that cursor only after saving the snapshot. Repeating a write ID must not
create a second external event.

For example, a copied `tend.station.ts` can import an authored connector:

```ts
import calendar from "./my-calendar"

export default createDayContext(profile, dayCoreSettingsOf(values), {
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

`gog-station.ts` is the included Google adapter. It owns the Google response
format and CLI calls; Day's clock, picker, AFK prompts and write queue do not
call `gog`. If the station runs on another machine, only that machine needs
the chosen adapter's executable and credentials. The desktop can open an
authorization URL from that machine without storing its refresh token.

Day's **Sync Day now** press reads the selected calendars and drains queued
writes. **Reload calendar list** only refreshes the picker choices. All-day
events appear as one collapsed row above the clock; expansion scrolls through
every title without growing the agenda. They never occupy a timed lane or start AFK.

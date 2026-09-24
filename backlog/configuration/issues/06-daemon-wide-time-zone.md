# CFG-06 — One time zone for every station, held by the daemon

ID: CFG-06
Status: needs-triage
Type: task
Priority: unprioritized
Created: 2026-09-24
Blocked by: none
Project: [Stations](../../stations/spec.md)
Spec: [Configuration without forks](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: Day's plan, [§5 row T10](../../day-station/plan.md#5-dependencies-and-risks) and [§8 gap 2](../../day-station/plan.md#8-readiness-review--what-this-page-fixes-and-what-it-still-owes)

## Problem

A station that keys anything on "today" or sets a timer in wall-clock terms
needs a zone, and there is nowhere for it to read one but its own settings.
Settings are per station: `settingsOf(schema, values, station)`
(`packages/tend/src/settings.ts`) reads the one station's `settings.json`,
and nothing on the `Tend` handle answers for the whole daemon. Day carries
its own `zone` (`examples/contexts/brian/contexts/day/settings.ts`,
`DAY_SETTINGS.zone`) and reads it through `planningClockOf`
(`contexts/day/time.ts`), the one door every one of its time rules goes
through. The next station that keeps a day — a report at 08:00, a "one per
day" rule, a timer that fires with no client attached — would add a second
zone the person must keep in step with the first.

The host's own clock is no answer: Day runs on dev-brian, whose zone is UTC,
and a daemon tick with no client attached has no device zone to borrow.
Brian's ruling (plan §8 gap 2, 2026-09-23) replaced "the zone follows the
device" with a zone he picks in settings, held daemon-wide, that every
station converts its host's clock to. The plan's §4 time rules that still
say "render in the client device's zone" are superseded by that ruling.

## Outcome

The person picks one zone, once, in Settings. It is an IANA name
(`Europe/Madrid`), never an offset, or it is wrong twice a year. Every
station reads it from the daemon that hosts it; none declares its own. Day's
`zone` setting is the first consumer to switch: `planningClockOf` reads the
daemon's zone and `DAY_SETTINGS.zone` is deleted.

## Acceptance criteria

- [ ] A daemon-wide value for the zone, readable by every station's code
  through the `Tend` handle (`packages/tend/src/handle.ts`; the name is the
  builder's to propose), typed as a string holding an IANA name.
- [ ] A value that is not an IANA name `Intl.DateTimeFormat` accepts, or that
  is an offset (`+02:00`, `UTC-3`), is refused where it is entered, in the
  daemon's words, naming what was given.
- [ ] Settings draws one row for it, entered by the person (a paired device
  included, never an agent), gated like `stations.configure`.
- [ ] An unset zone is a refusal in the daemon's words naming where to set
  it, when a station reads it — not a silent fall back to the host's clock.
- [ ] A change to the zone reaches a running station without a reload of
  its source (the rule a station's timers re-derive from).
- [ ] No agent ever receives the zone: it is not in any tool, prompt,
  transcript, mail or board a session can read (plan §4: "Agents receive
  `now` and relative words; never a zone"). A test says so.
- [ ] Day switches: `planningClockOf` reads the daemon's zone,
  `DAY_SETTINGS.zone` and its `settings.json` key are deleted, and Day's
  time suites (`contexts/day/time.test.ts`, `settings.test.ts`) pass against
  the daemon-wide value.
- [ ] Nothing zone-shaped is Day-shaped: no station id, no "planning day",
  no working hours in core (SDK generality).

## Open questions

- Per host or one value? Credentials are per host, entered on the host and
  shown as status on the Mac (CFG-05b). A zone is not a secret: may the Mac
  hold the one value and hand it to its remote daemons, or does each host
  hold its own (and Settings say which host differs)?
- Where does the row live: a new Settings section (General, Time), or beside
  the stations?
- Is the zone the only daemon-wide value, or the first of a small
  daemon-wide settings surface other stations will want (a working week,
  a locale)? The ticket is written for the zone alone.

## Comments

- 2026-09-24 — Filed from Brian's ruling q05 on the Day Rulings page: file
  the core ticket for a daemon-wide time-zone setting now; Day's own `zone`
  setting (read through `planningClockOf`) switches to it later. Day's
  `zone` stays as it is until this lands.

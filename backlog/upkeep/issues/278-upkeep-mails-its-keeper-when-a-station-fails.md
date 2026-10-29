# UPK-278 — Upkeep mails its keeper when any station on any machine starts failing in its own code

ID: UPK-278
Status: done
Type: bug
Created: 2026-10-29
Project: upkeep

## Why

R-391 (report 229). Pantry on dev-brian failed every pass from 22:48Z ("requests.progress.note is 1294 characters; it keeps at most 1000") and stood "Failing · dev-brian" with Fix in Upkeep, but nobody was told; the keeper learned of it from Brian's screenshot half an hour later while database leases stalled.

Upkeep's `stationHealth` section in `examples/stations/brian/stations/upkeep/station.ts` heard both machines' health on every frame change but only fed `fixes.ts` to stand the station under Stations. No mail reached the keeper.

## What

- On every health Upkeep hears, each station on any machine wearing a failure of its own code (`frameTraitOf(kind).failure === "code"`, via `failingStationsOf`) is keyed by machine + station + failure text with its numbers set aside. A key not yet mailed goes to the keeper through `toKeeper`, the path reports' mails use: the machine, the station, the failure, the top five stack frames, and that Fix in Upkeep is offered.
- Mailed keys live in `upkeep.json` (`failuresMailed`), so a reload does not mail again. A key stays while its failure stands or its machine went unheard; a healthy station drops it, so a new failure mails again. A mail that cannot be delivered is not recorded and is tried on the next health heard.
- Settings refusals and Upkeep's own failures are not mailed. No timer.
- README "A failing station's way" step 1 says so.

## Comments

- Tests in `upkeep/tend.station.test.ts`: a remote code failure mails the keeper once with machine, station, failure and frames; the same failure heard again or with another count does not mail; healthy then failing mails again; settings-refused and Upkeep's own failure start no keeper; a reload with the key in state does not mail.
- Landed in the commit that adds this ticket (R-391 · UPK-278).

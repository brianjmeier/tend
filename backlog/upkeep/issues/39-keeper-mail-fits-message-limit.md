# UPK-39 — Upkeep's mail to the keeper always fits the message limit

ID: UPK-39
Status: done
Type: bug
Created: 2026-10-22
Project: upkeep

## Why

Every Upkeep pass failed with "A message body is at most 16 KiB; this one is
27048 bytes" and the sidebar showed Upkeep "Failing" (report 23 on local, R-89).
`handedWords` in `examples/stations/brian/stations/upkeep/brief.ts` joined up to
eight cases, each with its full report: every kept filing and its last calls
with their whole inputs. Nothing capped the total, so `handToKeeper` sent one
oversized mail, the daemon refused it, and the same mail was retried every pass.

## What

- `lib/text.ts` owns the fit: `MAIL_FITS_BYTES` (12 KiB, headroom under the
  daemon's 16 KiB) and `fitBytes`; Backlog's `BRIEF_MAX_BYTES` is that constant.
- The keeper's copy of a report carries the first filing in full with at most
  its last 3 calls, call inputs cut to 300 characters, and the later filings
  counted ("+4 more filings, same trouble") by their titles only.
- A case still over the limit is cut with "… (cut; read report N on <machine>
  in full)".
- `handedMail` packs as many cases as fit; `handToKeeper` marks only those
  handed, and the rest go on the next pass.
- `holdWords` and `reporterAnswerWords` cut the reason and the answer to fit;
  `yourReportWords` goes through the same case fit.

## Comments

- Landed in the commit that adds this ticket (size: reload). Tests: `brief.test.ts` (packing under the limit, a
  40 KiB report cut, the other mails fit) and `tend.station.test.ts` (an
  oversized batch reaches the keeper over several passes and the loop never
  fails).

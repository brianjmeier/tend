# 03 — Which frictions block daily use?

Type: grilling
Status: resolved

## Question

Which of the verified daily-driver frictions matter most to Brian for starting
to use Tend every day — picking the first prop-1 hardening slices?

## Answer

**All four** (Brian, 2026-07-31):

1. **Sessions survive restarts** — today a reboot leaves every session "not
   running" with open/board/reply disabled and no revive verb (ticket 06).
2. **Painless upgrades** — installing a new build silently re-adopts the old
   daemon unless it's TERMed by hand; a backup dir inside `contexts/` bricks
   every context (tickets 07, 09).
3. **Lightweight ad-hoc contexts** — the lightest example is ~280 lines, no
   editor types outside the repo, Context Builder is a full interview
   (ticket 11).
4. **Watcher durability + visibility** — every monitor loop swallows errors via
   `catchAll`; a wedged watcher is invisible (ticket 10).

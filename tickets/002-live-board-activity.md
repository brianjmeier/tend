# TICKET-002: Live board activity (what agents are doing)

**Status:** done (2026-07-01)
**Label:** P0
**Area:** contexts
**Depends on:** 001, 008
**Created:** 2026-06-22

## Summary

Make the board convey live work, not a static roster. Today a session shows only
a status glyph + branch, and the monitor/scheduler automation is invisible.

## Context

- `app/main.js` `renderSession()` renders `statusGlyph(status)` + title + branch.
- `renderSections()` shows inbox event counts as "N waiting" only.
- The vision: "see the groups of agents and what they are doing." Right now you
  cannot tell what an agent is actively doing without entering its terminal.

> **Update (2026-07-01): done.** The activity signal is a new board-state field,
> as the note below suggested: the tend extension stamps
> `activity: "turn"|"idle"` + `lastActivityAt` on the session record from pi's
> `turn_start`/`turn_end`/`agent_end` events (dead-pid downgrade clears it), and
> both board transports pass it through with zero Rust changes. The board
> renders a pulsing dot + "active <time>" per in-turn session (a stale turn flag
> decays after 15 min), sections show the newest ≤3 event lines with a "stuck"
> badge for failed/dead-lettered events instead of a bare count, monitor rows
> show scheduler health (ticket 008), and the status bar carries a
> sessions/monitors summary. The quiet poll is now self-scheduling: 5s local,
> 12s remote, doubling to a 60s cap on consecutive failures — bounded for SSH.

## Acceptance criteria

- [x] Per-session activity indicator: running/waiting/turn-in-progress, last
      action or last output timestamp.
- [x] Inbox/route activity surfaced beyond a raw count (what arrived, what routed,
      what's stuck).
- [x] Scheduler/monitor health visible on the board (running/stopped, last tick,
      next tick) — consumes ticket 008.
- [x] Updates without a manual Refresh (poll or event subscription), bounded so
      it does not hammer SSH.

## Notes

- Backend already emits terminal output events; a lightweight session-activity
  signal may need a new board-state field rather than parsing terminal bytes.

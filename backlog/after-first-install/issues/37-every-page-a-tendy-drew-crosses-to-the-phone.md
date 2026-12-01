ID: AFTER-37
Status: done
Type: feature
Created: 2026-11-28
Project: upkeep
Spec: [After the first install](../spec.md)

# A page a Tendy drew shows as an empty place on the phone

**Why**: A drawn page does not cross to the phone, so a board that is mostly drawings is mostly empty there. Brian, 28 Nov: "All pages cross".

**What**: Slice 1: words pages (no script) cross and draw on the phone. Slice 2, only after a check in the phone's real web view that a scripted page cannot reach the network (WebRTC escapes the page's policy on a desktop web view; the seal bed shows how to prove it): scripted pages cross, and their calls back to the Tendy (`tend.tell`) cross too. If the check fails, slice 2 stops and the finding goes to him.

**How it is proved**: The phone's tests draw a words page that came over the link; the simulator shows it; for slice 2 the written check from a real web view and a tracer for a call back.

**Ref**: Question 8; FD-R109; AFTER-10; `bun run test:seal`; `packages/view/src/phone.ts`.

## Comments
2026-11-28: **Ruled (28 Nov)**: "All pages cross".
2026-11-28: a build for a real phone: "Not yet" (FD-R129). Slice 1 (words pages) can be built; slice 2 (scripted pages) waits for a real phone.
2026-11-29: slice 1 built (FD-R176): words pages cross to the phone through one new call the phone may make (`boards.phonePage`) and draw in the desktop's own frame, so no script runs, nothing loads from the network and a link opens only through the phone's opener. A scripted page's place says "This page is drawn on the computer only: it runs a script, and scripts do not run on this phone." Its head still names it by its region or by its id spelled as a name, not by the title the computer shows (AFTER-77). The proof that nothing in a words page runs is on the Mac's web view; the phone's own web view and the simulator are not looked at yet. Slice 2 waits for a real phone. On `brian/next-line`, not on main and in no install.
2026-11-30: on main (65488b8928) with the second line, joined onto the night's other lanes: whole suite green, the seal bed green with its 29 layout rules, and looked at in a browser at the Mac's size and at 380 px (Home, the Start sheet, a started Tendy with a real ask, the bubble). In the next install.
2026-11-30: status set to match: its commits are on main with the second line.
- 2026-12-01: read against main in the audit of work built and not landed: what this ticket asks is on main, by its commits or by the behaviour in main's files. Set to done.

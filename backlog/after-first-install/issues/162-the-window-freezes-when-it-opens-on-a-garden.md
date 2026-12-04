ID: AFTER-162
Status: done
Status was: doing (the guard is on main; the row that sets it off is not found)
Landed: 9ecdbc225a
Type: bug
Created: 2026-12-01
Project: upkeep
Spec: [After the first install](../spec.md)

# The window freezes when it opens on a garden

**Why**: 1 Dec (FD-R313), installed 0.1.25. His words: "tend is buggy as f", "closing and opening freezes it instantly", "mimosa never opened fine. I opened it and it froze". The window restores its last tab at the start, so once the garden that freezes it is the open tab, every start freezes.

**What**: Opening any garden never hangs the window, whatever its board holds and at any zoom. A part of a board that fails draws its trouble once and stays still; it is not drawn again until what it is given changes.

**How**: Branch `brian/window-hangs`. Measured on the frozen window: its page process at 90 to 97 % of a core and growing by about 1 GB a minute, the main thread always inside the queue of small tasks, with layout forced, elements thrown away, errors made and requests started; both daemons quiet. Not reproduced headless in the first hour. Suspects in order: the board's camera effects fighting the bound when a card is taller than the visible box at a small zoom, with the region's error boundary clearing its error on every draw and so trying forever; page drawings that remount and fetch again; a stream redial with no delay. The boundary is fixed first, test first, whether or not the hang reproduces. **His to say**: until the fix is installed, the only way to open the window is to set aside its saved state (tabs and sidebar layout); that is the installed app's data and waits for his yes. The next install waits for this fix too.

**Known on 1 Dec, 09:51** (FD-R320): the freeze starts when the composer of a garden on the far machine is open. Measured from the system log of a live catch: opening the composer sends four requests, three of them to the far machine and still unanswered; 415 ms later the daemon pushes one update into the page; 30 ms after that the loop runs at five requests a round every 25 to 30 ms and the page never takes another answer. So the cause sits where a pushed update meets a conversation whose reads are unanswered, and the reproduction holds those reads open. The measurements are in `window-hangs-FACTS.md` beside the lane. His saved window state was set aside twice on his word (FD-R319); after a freeze the window saves the frozen tab again, so it is set aside again before he reopens.

**On main, 1 Dec 11:56** (FD-R343, `9ecdbc225a`): the guard. Why one throw became a freeze: the drawing library's own guard cleared its error on every change of the store, so a part that threw was mounted again, with three reads, each time. Now a row, the transcript, the asks and the window's frame each catch their own trouble and say it once ("This row could not draw: why", with Try again; "The window could not draw", with Home), retrying at 1, 2, 4, 8 and 16 seconds and then every 30, with one alert. The row that throws is still not known: the scrubbed copy of the conversation never looped at any size or split. With the guard installed the window stays usable and names the row, and this ticket closes when that row is found and fixed.

**Left**: the line does not say it retries by itself; a failed region sits under "Nothing is drawn on this board yet"; the retry marks look like close presses; "could not draw" and "cannot be drawn" are both used; the drawing library logs an error on each try; the 44 px press on a canvas is proved by its style rule only, to be checked on the phone simulator at the install.

- 4 Dec: closed as landed. Brian, 4 Dec: "Close those 51." Evidence: 9ecdbc225a; its small "Left" wording items are carried into AFTER-133.

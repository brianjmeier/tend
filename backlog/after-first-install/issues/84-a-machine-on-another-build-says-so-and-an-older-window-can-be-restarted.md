ID: AFTER-84
Status: done
Landed: 6392f6d7f7
Type: feature
Created: 2026-11-29
Project: upkeep
Spec: [After the first install](../spec.md)

# A machine on another build says so on its line, and an older window's sentence carries a Restart press

**Why**: Two leans of 29 Nov (FD-R166, FD-R167) left a way open that was his to say. He picked, 29 Nov: "Say it on the line" and "Sentence plus a Restart press".

**What**: 1. A linked machine's line in Settings and in Health reads its own build and, when that differs from this computer's, says it runs another build than this computer. 2. The sentence the builds gate shows when the window is older than its daemon carries a press that restarts the window onto the installed build. The press is native (a reload loads the same older page); no new dependency.

**How it is proved**: Tests at the line with two builds that differ and two that match; the gate's sentence with its press on the fake; one real run after an install with the window left open.

**Ref**: FD-R166, FD-R167, FD-R190. The builds gate; Settings › Machines; Health.

## Comments
2026-11-29: ruled with the ask tool. Waits for a free builder.
2026-11-29: started on `brian/night-machines19` from main.
2026-11-29: built and reviewed on `brian/night-machines19`; a fix round is running (FD-R200).
2026-11-30: on main (6392f6d7f7), whole suite green: a linked machine's build stands on its line in Settings and Health, and the builds gate carries Restart. Refusals the phone matches by their words are not yet given kinds (the list is in `night-machines19-REPORT.md`). Not yet looked at in the installed window.

- 4 Dec: closed as landed. Brian, 4 Dec: "Close those 51." Evidence: 6392f6d7f7.

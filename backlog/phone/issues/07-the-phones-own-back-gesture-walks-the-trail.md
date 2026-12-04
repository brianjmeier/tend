ID: PHN-07
Status: needs-triage
Status was: todo
Type: improvement
Created: 2026-11-30
Project: phone
Spec: [The phone and the iPad reach Tend Gardens](../spec.md)

# The phone's own back gesture walks the trail

**Why**: The app before Gardens walked a pane's trail when the phone's own Back was used (the edge swipe, the system's back button): it pushed an entry for each step and listened for the step back. Neither main nor the arrows' branch does; found by the isolated review of the back and forward arrows (AFTER-108). The port rule: what the old app had comes over whole.

**What**: On a phone the system's back steps the shown pane's trail exactly as the bar's Back press does, by the same command, and at the trail's start goes Home as the press does; at Home with nothing behind it leaves the app to the system. Forward by the system, where a system has one, steps forward.

**How it is proved**: A test through the page on a phone: after three places are opened, two system backs show the first; the bar's Back and the system's back land in the same place from the same start; at Home nothing is swallowed. Looked at once in the simulator and on the phone build.

**Ref**: FD-R269. `origin/backup/main-before-gardens`, `Shell.tsx:958-970` (`popstate`, `onBack`); `apps/app/src/shell/history.ts` (`stepped`), `apps/app/src/shell/shell.tsx` (`PaneSteps`).

## Comments

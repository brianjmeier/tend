ID: AFTER-166
Status: doing
Type: bug
Created: 2026-12-01
Project: upkeep
Spec: [After the first install](../spec.md)

# Safety judges ordinary work the way the old Tend did

**Why**: 1 Dec (FD-R330), installed 0.1.25. A Builder stood behind four Safety refusals of plain reads. His words: "ok safety is just whatever at this point...let's check the config we had on the old tend it was ok before we dont need to reinvent it".

**What**: A Tendy's ordinary work (loading a skill, listing and reading files, running tests, read-only git) runs without a reviewer being asked, by his own rule list, as in the old Tend. What no rule covers goes to a reviewer that is told what ordinary work is. The list is his old one exactly, pushes included (FD-R331).

**How**: Branch `brian/safety-old-rules`. The old Tend allowed these by the rule list in his set-up (`pi/agent/permissions.json`); the new one has the same engine with an empty list. Three parts: the shell reader no longer sends a quoted file name to review; the reviewer's policy text is a setting, filled from his old reviewer file; his rule list reaches Home on each machine from his set-up, by a route reported to him before it is built. The comparison is `safety-old-config-REPORT.md` beside the lane.

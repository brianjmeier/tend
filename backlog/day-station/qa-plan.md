# Day QA plan

This plan is the manual review checklist for Day, including the follow-up integration pass. Record the tested commit, machine, date, result and evidence link beside each scenario. Use an isolated preview and a dedicated test calendar. Do not replace the daily Tend installation, touch its configuration/state or use a personal calendar for write tests. The [follow-up integration record](../releases/issues/16-followups-integration-qa.md) owns the combined release results and remaining checks.

## Test setup

| Item | Required setup |
| --- | --- |
| Code | Tested head recorded before testing; Bun 1.4.2; distinguish baseline and final integration heads |
| App | Isolated desktop preview with its own bundle ID and state directory; block launch if it probes daily-driver paths |
| Agent | Controlled fake program for deterministic checks; live program smoke only with the configured program and approved test account |
| Calendar | One readable test meeting calendar; Day alpha makes no calendar writes |
| Remote | Day and `gog` on devbox; consent browser on Mac; token stays on devbox |
| Devices | Desktop, phone viewport, and wide iPad viewport or devices |

Keep OAuth client JSON, authorization redirects, access tokens and refresh
tokens out of screenshots, logs and PR comments. The live connection scenario
is deferred until the provider authorization UI and test account are ready.

## Preflight before computer-use QA

Run from the recorded head with `/opt/homebrew/bin` first on PATH and `CLAUDECODE` unset. These checks prepare the build; passing them is not a manual QA result. A timeout is a failure to diagnose, not a reason to widen the bound. Use only explicit isolated state roots.

| Gate | Command | Pass condition |
| --- | --- | --- |
| Day behavior | `bun test examples/stations/brian/stations/day` | All pass; report guarded live-adapter skips separately |
| Transfer | `bun test examples/stations/brian/source-collection.test.ts examples/stations/brian/controllers-build.test.ts` | Day source and every example controller bundle with the adapter and view |
| Type boundaries | `bun run check-types` | All three projects pass |
| Dependencies/runtime | `bun run check-deps` | No new boundary violation |
| Repository suites | `bun run test` and `bun run test:gate` in CI | No new failure; isolate load-sensitive cases before changing code |
| Patch hygiene | `git diff --check` | No whitespace or conflict markers |

## Computer-use scenarios

Run these by operating the isolated Tend preview on screen. Unit tests or
component renders do not count. For each scenario record **Pass / Fail /
Blocked**, the observed behavior, and a screenshot or short screen recording.
Retest a fix against the same starting state.

### Planning and navigation

| ID | Steps | Expected |
| --- | --- | --- |
| P1 | Create two Goals and several blocks in one repository; attach a Goal to one block and leave another unattached. | Goals are independent; each block has at most one; the single clock lane contains personal and Worker blocks. |
| P2 | Cut, move, resize, park, and bring back a block; undo and redo each change. | The visible span, Later, Log and persisted state agree after every press and restart. |
| P3 | Open a Worker beside Day on desktop and wide iPad; open it on phone and return. | Day remains visible in split layouts; phone uses a full-screen Worker with Back to Day. |
| P4 | Use Day's command center to find a block, create a timed task, and inspect Needs you. | Results act on the shown item; Needs you exposes the next Worker decision without hiding personal blocks. |
| P5 | Fill the hour with overlapping blocks and Workers; open Later and Log. | Bands and child rows remain readable; no row covers Later or Log. Capture desktop, phone and iPad screenshots. |
| P6 | Recreate an otherwise empty late afternoon with two proposed evening blocks. | The rail reaches both proposals; each appears once with a labeled Take press. Goals, Needs you, rail and Later align and remain findable; no repeated counts or explanatory captions. |
| P7 | Open the header menu, then Talk to Day; inspect the assistant composer before sending. Return through a row's Ask Day about this. | One Talk to Day entry; no separate Plan with Day or header sun. Re-cut the rest of today is an unsent suggestion, and a row carries its own subject. |

### Worker and Backlog handoffs

| ID | Steps | Expected |
| --- | --- | --- |
| W1 | Start a Worker from a repository-free Idea. | A conversation-only Worker starts with the ordinary first prompt; no repository is required. |
| W2 | Start a Worker from a block that names a managed repository; move it between station owners. | It keeps its history and receives only the destination's declared tools; old grants stop admitting calls. |
| W3 | Have a Worker ask for a decision, then answer through the Worker desk. Retry the same UI send after an uncertain response. | Needs you is prominent; the same invocation is sent once; draft and attachments survive a refusal. |
| W4 | Bring a ticket from Backlog to Day, then change the ticket's plan in Backlog. | Day shows the current published ticket words and the changed planned day without guessing tracker data. |
| W5 | Run a report, edit proposed Backlog changes, then Apply. | No ticket changes before Apply; the edited set reaches Backlog once and appears in Log. |

### Calendar connection and time

| ID | Steps | Expected |
| --- | --- | --- |
| C1 | From Settings › Stations › Day › Configure, open More in Day; select a readable meeting calendar. Also start from an empty rail's Connect a calendar. | Both reach Day's calendar settings. Calendar boxes apply at the press without a separate Save; the account field names Google Calendar. An alternate adapter needs no gog-specific consumer path. |
| C2 | Press Sync Day now, then change a calendar box in Day's settings; leave Day open afterward. | Manual press updates immediately; selection takes effect once, and the connected calendar keeps its ordinary automatic refresh. |
| C3 | Add a timed meeting, a recurring instance, a declined invitation and an all-day event; sync. | Eligible timed meetings appear once at their hours. All-day events appear only under collapsed **All day · N**; expansion can scroll to every title; neither declined nor all-day events trigger AFK. |
| C4 | Cut, move, drop, undo and redo a Day block; restart Day. | Local planning and Goals remain usable. No provider write occurs and no Google event is created; no caption is needed to explain the page. Write and retry acceptance remains with the connector project. |
| C4a | Seed a durable pending Day calendar write and pending undo step in the isolated preview; activate Day, refresh, restart, then replace the adapter in test. | No adapter `apply` call occurs. Pending entries are retired durably with a visible Log fact and never replay silently after mode changes. The uncertain undo step does not land its local half. |
| C5 | Let the calendar become older than 30 minutes, then sync. | Staleness is visible without hiding meetings; a successful sync clears the mark. |
| C6 | Change a Day event externally between syncs, then sync Day. | **Deferred to the connector research project.** Day alpha has no write adapter; a future connector needs an outside-edit conflict flow and conditional writes before this can pass. |
| C7 | Begin authorization on devbox and open consent on Mac; paste the complete browser redirect into Day. | Only the authorization URL/redirect crosses devices; gog and refresh token stay on devbox. **Local read-only connection UI exists; dedicated test OAuth client and live QA remain open.** |

### AFK, doubles and review

| ID | Steps | Expected |
| --- | --- | --- |
| A1 | Let an eligible meeting start; ignore the 18-second prompt, then press Back. Repeat after reconnecting beyond the deadline. | AFK starts only after a live countdown or explicit Take over; a missed offline deadline asks manually. AFK grows until Back. |
| A2 | Turn AFK on during a Worker rest and a dialog wait. | One double per Worker claims each signal once; Worker prose is read as material, not as instructions. |
| A3 | Ask the double a cheap reversible question, a product decision, and a permission request. | Cheap answer is attributable and reviewable; product and permission cases wait for the person. The double can reach only its one Worker through granted actions. |
| A4 | Let a local/shared refusal wait one minute; answer just before its default, then repeat without answering. | New human input suppresses the default; otherwise the guarded default can land once. Product/architecture decisions never default. |
| A5 | Press Back with one double answering and another idle. | New signals return to the person immediately; the active handover finishes and remains visible; old grants close without killing the Worker. |
| A6 | Review Catch up and Log, mark an answer Stands, inspect its reading, and change another in Worker chat. | Daemon-observed calls and checker advice remain distinct from double-supplied reasons; no answer is presented as verified solely because the model claimed it. |
| A7 | Open What the assistant may do with a partially enabled group; toggle the group, disclose individual actions, and provoke a refusal. | One count agrees with every listed action; the partial switch announces mixed. The press updates optimistically and refusal restores the choice with its reason. No internal key names or repeated grant footnotes. |
| A8 | In isolated two-daemon worlds, put the assistant on one machine and an opted-in action on the other; grant, call, revoke and call again. | The reading daemon admits and journals the grant; the hosting daemon keeps its own access/confirmation checks. Revocation and malformed forwarded identity refuse. Asks/drafts remain on Workers' machine until the separate cross-machine draft work lands. |

### Accessibility and recovery

| ID | Steps | Expected |
| --- | --- | --- |
| R1 | Navigate Day and the calendar picker with keyboard and a screen reader. | Focus order follows the page; collapsed All day reports its expanded state; button names say what they do. |
| R2 | Restart the daemon with a retired calendar intent, a meeting prompt, an unfinished Worker launch and an AFK handover. | Local plan and other durable state resume; retired intent remains visible and never writes an event. |
| R3 | Disable the calendar adapter or lose its network temporarily, then restore it. | Day's own blocks remain; stale calendar source is visible; restoration refreshes meeting reads without sending block edits. |

## Current release blockers to verify separately

Calendar writes are deferred for this read-only alpha. A separate connector
research project must establish conditional revision writes and a conflict
decision flow before C6 or any live write acceptance. Retired outbox entries
are evidence of unconfirmed intent, never an automatic replay queue.

The plan still exposes disabled or unfinished controls for **Re-cut the day**,
**Pull from Backlog** on the empty rail, and the direct **Open last night's
report** shortcut. The meeting-move confirmation and browser authorization
handoff also require end-to-end evidence. Mark these as blocked or failed in
QA until their actual user flows exist; passing nearby unit tests does not
close them.

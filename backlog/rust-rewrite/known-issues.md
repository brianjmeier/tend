# Known issues the rewrite must not migrate

Source: the 236 Upkeep tickets (`backlog/upkeep/issues/`, UPK-01…UPK-236, all
`done/bug` as of 2026-10-28), with `.scratch/upkeep/triage-2026-10-21.md` and
`docs/design/upkeep-fixer.md`. Grouped by the mechanism that failed, not by the
station that reported it. Every invariant is written to become a failing test
first (README: "Every step: failing test first"). A group whose invariant spans
modules also becomes a named scenario in the Rust acceptance crate (C9 in
`modules.md`), and this text is that scenario's oracle.

**Where** names a core area (sessions/turns, mail, capabilities, machines,
scarf runtime, diagnostics, boards, wire/CLI, workspaces, app) or a scarf
(Workers, PRs, Pantry, Upkeep, Safety, Backlog).
**Rust** says whether the TS fix is the right design to port (**keep**) or the
rewrite should build it differently (**redo**).

33 groups, 211 tickets. 25 tickets set aside as TS-only or dropped by a ruling (last section).

## Most likely to break in a naive port

1. **Stop outranks everything in flight** (group 1).
2. **Tool list follows the session's current station on every call** (group 4).
3. **Every cancelled pass or call ends within the grace** (group 7).
4. **Mail to a session that cannot take it is held or settled, never retried forever** (group 2).
5. **A transport is retired only when no bytes arrive, and reads retry across a reconnect** (group 6).

---

### 1. Turn lifecycle: Stop and in-flight deliveries
- **Invariant:** After a person's Stop, no tool result, queued delivery, steer, wake or program-started turn begins a turn until that person sends or presses Continue; a steer is spoken exactly once; Stop before any output returns the message to the composer.
- **Where:** core, sessions/turns (one owner per conversation).
- **Covers:** UPK-118, UPK-109, UPK-56, UPK-32, UPK-104, UPK-220.
- **Rust:** redo. The TS fix is a latch (`isStopLatched`) bolted onto many paths. In Rust, make the turn one state machine owned by one task, and check a stop generation at every dispatch. Keep the transport fact `steersOutliveTurn` (Claude Code) from UPK-56.

### 2. Mail to sessions that are not ready, gone, or badly addressed
- **Invariant:** Mail to a session that is compacting, switching program, resting or archiving waits quietly (resting revives) and surfaces once only if the condition sticks. Mail to a session whose checkout or record is gone settles terminally, and the sender hears why once. No mail is delivered twice. `to` accepts ids and callsigns, a session can read its own callsign, and a request id Tend mints always passes its own id grammar. A prompt that meets a busy turn (Pi's "already processing") is queued behind it and sent when the turn ends, never failed.
- **Where:** core, mail.
- **Covers:** UPK-137, UPK-162, UPK-173, UPK-54, UPK-20, UPK-151, UPK-143, UPK-184, UPK-198; reports 120, 121, 150, 160.
- **Rust:** redo. TS grew per-state cases inside a retry loop (UPK-137: 276 wakes). Model delivery readiness as one enum (`Ready | Wait(reason) | Gone(reason)`) that the mail queue matches on. Make request ids a newtype built only by a validating constructor.

### 3. Presses answer what actually happened
- **Invariant:** No press answers an empty success. A press that cannot run now says why, and names the PR state (merged, untracked) or the holder. A refusal is reported upstream as a refusal, never as "working". A press whose hand-off holder is gone starts a new holder or revives an archived one, never a standing refusal.
- **Where:** scarf runtime action contract; PRs.
- **Covers:** UPK-09, UPK-11, UPK-25, UPK-77, UPK-125, UPK-229; devbox report 134.
- **Rust:** redo. Make an action's return type `Done(..) | Queued(cond) | Refused(reason)` with no unit-like success, so `{}` cannot be returned.

### 4. Session moves, program switches and grant loss
- **Invariant:** A session's tool list and grants come from its *current* station, program and grants, resolved when the call arrives. A move, a program switch, a freed-then-restored clone or a declaration that a move overtook never leaves the session with only the base tools. A call that races a move is judged against the station that holds the session, and is not logged as a stuck session. Two grant lists for one kind of session (a Worker and a workflow node's sub-Worker) cannot drift: monitors belong to every Tendy. A brief names only tools the session it goes to is served. A session gets the same tools whatever model or provider it runs on, and a relaunch after a first turn that never started gets them again.
- **Where:** core, capabilities; Workers (worker record restore, UPK-171); PRs/Upkeep grant lists.
- **Covers:** UPK-02, UPK-05, UPK-07, UPK-12, UPK-65, UPK-138, UPK-140, UPK-141, UPK-170, UPK-171, UPK-196, UPK-206; reports 5, 6, 8, 11; devbox reports 8, 9, 10, 16, 24, 28, 29, 42, 45, 133, 135, 137, 141.
- **Rust:** redo. TS caches a declaration per issuer, then patches races with `movedFrom`, `holderFor`, `declareAfterMoves` and `agentReach` retries (five tickets for one cause). Derive capabilities on each call from the session registry, with no cached declaration. Grant lists come from the station that briefs the session, not a hard-coded allowlist (UPK-02, UPK-65).

### 5. Authority is read from owner state, never from caller input
- **Invariant:** What a call may touch is decided from state its owner holds: the session tree (children and grandchildren), the named folder or root, the managed repository, the PR's own threads, Safety's push limits, Brian's reviewer choice. Caller text, search qualifiers and files the caller can rewrite never decide it. A project or workflow file never grants a Worker the PRs station's jobs. A peer daemon's admission of a forwarded call is final. A supervisor reaches every session in its tree whatever scarf each wears: it reads each one's state, transcript and report, and can cancel it; a child that ends without reporting reaches its supervisor as ended without a report.
- **Where:** core, admission; Safety (push limit); PRs (find, resolve, reviewers); Workers (tree reach).
- **Covers:** UPK-13, UPK-21, UPK-31, UPK-59, UPK-64, UPK-106, UPK-166, UPK-172; report 43; devbox reports 1, 21, 46, 47, 51, 53.
- **Rust:** keep the rules; redo the shape. Put one admission function per verb class that takes typed owner state, so a verb cannot skip scoping (UPK-64 was the one verb that forgot).

### 6. Cross-machine connection drops and retries
- **Invariant:** A transport is retired only after probes go unanswered *and* no bytes arrived in that window. A read in flight retries once across a reconnect. A remote catalogue timeout keeps the last good tools, and a local session keeps its tools through a devbox blip. Invalidating an already-closed connection is not a second error. Session verbs (send, files to the person) route to the machine that hosts the session. A request that times out probes the link and never marks the machine reconnecting by itself; a forwarded call's link failure names the remote machine, never "no daemon".
- **Where:** core, machines/wire.
- **Covers:** UPK-23, UPK-82, UPK-114, UPK-135, UPK-167, UPK-117, UPK-182, UPK-222, UPK-227, UPK-230.
- **Rust:** redo. TS layered deadline-miss counters and probes over a per-request forward (UPK-135). Use one connection actor per peer that owns liveness (bytes seen, ping), with idempotent request ids so a retry after a reconnect is safe by design.

### 7. Cancellation: every pass, action and call stops when told
- **Invariant:** Every station pass, health run, action, judge and core call such as `sessions.transcript` ends within the cancel grace once cancelled, and writes nothing after. Work a retired activation leaves behind fails closed for its own caller only; a reload under live work never kills the daemon.
- **Where:** scarf runtime; Safety, Pantry, Backlog, Upkeep (each needed its own fix).
- **Covers:** UPK-111, UPK-123, UPK-126, UPK-133, UPK-139, UPK-144, UPK-149, UPK-188, UPK-205, UPK-208; reports 181, 182, 183, 186, 187.
- **Rust:** redo. In TS, cancellation was opt-in: each station had to thread `ctx.signal` by hand, so seven tickets hit `ForeignWorkUnjoinedError`. Make it structural: the runtime owns each pass's task scope and aborts it (drop the future). Stores refuse writes from an aborted scope. A scarf cannot opt out.

### 8. Restart, boot revive and rest
- **Invariant:** After a daemon restart, each session returns to its prior state. Resting builders are revived at once, released conversations go home only after hosting is up, and a session removed before its revive turn is skipped quietly. A daemon-caused stop is never reported as the agent's failure or as "finished". Rest notices say finished only for a report, interrupted for a restart, and never repeat.
- **Where:** core, sessions lifecycle; Upkeep (builders); Safety (reviewers, group 13).
- **Covers:** UPK-10, UPK-88, UPK-128, UPK-158; devbox reports 17, 20.
- **Rust:** redo. Write the boot order down as explicit phases (hosting ready → revive → release), not module init order (UPK-88 was a TDZ `z`). Give "stopped by the daemon" its own session state.

### 9. Long text and large output
- **Invariant:** No text is refused for length: not a message, mail, brief, ask, answer or keeper hand-off. Past the inline limit it travels as an attachment with a preview. External output over its cap is read from its tail, and terminal escape codes are stripped, not refused. A field with a display cap (an ask option's label or consequence) is clipped at a character boundary by its constructor, the full text kept; it never refuses the ask.
- **Where:** core, mail/wire (one "long" owner); Backlog/Upkeep briefs; PRs `checkLogs`.
- **Covers:** UPK-27, UPK-39, UPK-107, UPK-127, UPK-87; reports 79, 94, 96, 100, 101; devbox report 62.
- **Rust:** keep UPK-107's design (one owner of "long", attach at the one message seam). Build it into the message type from day one so no surface ever has its own cap.

### 10. Log and report classification and folding
- **Invariant:** A log group is keyed by kind, reason and subject, and keeps per-subject counts with first/last seen. A station refusing bad input is an answer, not a daemon error. The watcher files only errors still happening. A report folds into another only when both name the same failure (the last call's quoted answer). Work a shutdown or handover cuts off is one warning, never an error a log group files.
- **Where:** core, diagnostics/reports; Upkeep (watcher).
- **Covers:** UPK-35, UPK-73, UPK-131, UPK-136, UPK-177, UPK-187, UPK-215; report 51.
- **Rust:** redo the refusal half. TS sorts by error class and text (`action-failure-line.ts`). Return `Result<Answer, Refusal>` with refusal as a typed variant, so logging classifies by type. Keep the group key and the fold rule.

### 11. Action calls answer within the agent's tool timeout
- **Invariant:** Every action answers well inside the MCP client's 120 s limit. Slow work (seeds, restore hooks, Pantry waits) runs outside the call, its result arrives by mail, and a repeat ask returns the pending ask's state.
- **Where:** scarf runtime action contract; Pantry/Workers `database`; PRs restore hook.
- **Covers:** UPK-04, UPK-41, UPK-89; devbox reports 6, 32, 41, 49.
- **Rust:** keep (receipt now, mail later). Put a deadline in the action contract that the runtime enforces, so a scarf cannot block past it.

### 12. Program fallback, usage limits and model choice
- **Invariant:** A fallback off a spent program is said in the delegate answer, in the child's first message and wherever peers look. Spent marks are keyed by (credential, window), where a credential is `home`, `tag` or `own`; the provider belongs to the model, never the credential. The agent taking over is told it owns the work, and the limit is not its own. A content-filter refusal walks to the configured refusal fallback. A model can be launched exactly when the picker offers it.. Each reason to leave has its own way back: a budget 429 waits for the credential's declared reset, a plain 429 five minutes, a 401 a sign-in. A conversation moves up to the best rung that frees, not only the one it left; at a reset, moves go two at a time per credential. A pin holds a conversation on one ladder. Fences stay as Home config: a ladder serves a scarf only inside that scarf's fence, checked at write, boot, migration and spawn (modules F9). A rung whose credential this machine does not have is passed over; a start every rung refuses is held once, naming the setting, until the settings change, and is never retried.
- **Where:** core, conversations/agent policy.
- **Covers:** UPK-08, UPK-29, UPK-42, UPK-43, UPK-48, UPK-62, UPK-124, UPK-142, UPK-178, UPK-201, UPK-202, UPK-203, UPK-213, UPK-218, UPK-219, UPK-221; reports 15, 24, 193, 203; devbox reports 5, 36, 37, 48, 52, 60, 136, 139, 140.
- **Rust:** keep the rulings. Carry them as one landing record (`requested`, `landed`, `reason`, `until`) that every surface renders, instead of re-deriving the wording per surface (three tickets on wording alone).

### 13. Safety: verdict delivery and reviewer liveness
- **Invariant:** A check resolves on its verdict whenever it arrives before the caller's deadline; a failed prompt does not drop it. Each gated session gets its own reviewer. A reviewer that cannot answer (model error, no verdict tool, stopped by the daemon) is replaced at once, and its check answers "unavailable" right away, not after a 30-minute wait. A retired reviewer is deleted. Quoted greps are allowed by rule.
- **Where:** Safety scarf.
- **Covers:** UPK-03, UPK-40, UPK-45, UPK-46, UPK-49, UPK-50, UPK-63; report 25; devbox reports 7, 35, 68, 69, 70, 72, 73, 76.
- **Rust:** keep. One reviewer per session with verdict-only resolution is the right design. Port it with reviewer health as an explicit state, not inferred from session `failed`.

### 14. Safety: whose word counts
- **Invariant:** A reviewer judges with Brian's standing words: all of them in its own session when it is fresh, and those in the session a call cites, with what each reply answered. A call that serves an order Brian gave elsewhere passes. The cited session is found from the label Safety itself prints. Brian's typed words in an agent's own conversation naming a PR's reviewers let that agent request them. A child session's calls are judged with its delegation brief and Brian's words in each ancestor session up to the one he talks in. Brian's standing words reach the reviewer whole: past the inline limit they go as an attachment, never cut oldest first. A repeat refusal holds only until Brian's next message in that session; a call refused before it is judged again after.
- **Where:** Safety scarf; core gate (repeat refusals).
- **Covers:** UPK-75, UPK-80, UPK-91, UPK-112, UPK-122, UPK-186; report 27; devbox reports 31, 79, 80, 97, 101.
- **Rust:** keep. Cite sessions by id, not by a printed label to be parsed back (UPK-91).

### 15. Failures outside the worker's reach do not count against the work
- **Invariant:** A failure the worker cannot fix (checker down, usage limit, unmerged dependency, freed checkout, orphaned assignment, refused findings) parks the assignment on a condition the station can check. It never counts toward give-up, never re-sends the same brief, and is handed over once.
- **Where:** lanes lib (PRs, Backlog, Workers).
- **Covers:** UPK-14, UPK-44, UPK-47, UPK-71, UPK-94, UPK-152; report 53; devbox reports 39, 40, 43, 67, 77.
- **Rust:** keep. Make "park on a condition" a lane outcome next to success and failure, so the give-up counter only ever sees the worker's own failures.

### 16. PR lease and gates
- **Invariant:** A PR has exactly one lease holder at a time, shown as who, what for and since when. A finished or settled lane gives its lease back. A short head is refused. Gates are locks enforced in code: a gated PR stays draft and does not merge. One lock keeper per project; restacks are told bottom-up.
- **Where:** PRs scarf.
- **Covers:** UPK-103, UPK-116, UPK-121, UPK-147, UPK-155, UPK-165.
- **Rust:** keep. Tie lease release to lane settle in one transition, so a lane cannot settle without releasing its lease (UPK-155 and UPK-165 were the same leak).

### 17. PR progress and stalls
- **Invariant:** Every one of Brian's PRs either moves or asks him, once per reason. The recorded head and state match GitHub: a rebase before the station saw the merge is detected, auto-merge GitHub dropped comes back once the PR is ready, and an empty fix round leaves the head alone. A finished review is kept as the record after a merge or its own push. "Running" means a worker is on the PR.
- **Where:** PRs scarf.
- **Covers:** UPK-26, UPK-66, UPK-74, UPK-150, UPK-153, UPK-157, UPK-159, UPK-204, UPK-214; devbox reports 27, 78.
- **Rust:** keep UPK-157's progress invariant and unblock ladder. Port it as the scarf's main property test, not as a late add-on.

### 18. Brian's standing rulings live in code
- **Invariant:** Each ruling is a declared setting the scarf reads, shown where it applies: working hours, which bots review, due-date asks only on projects he leads, reviewer rule, approval-only hold, squash and force-with-lease pushes not held, builders at once, cheap-model triage of stray comments. A review bot's comment never starts a fix, and nothing rebases or force-pushes except for a conflict, a stack promotion or a refused rebase. Day-scoped rulings follow the person's local day: agents are told his local date, time and zone, and "today" never turns over at the UTC date change.
- **Where:** PRs, Backlog and Upkeep scarfs; shared cheap-model seam.
- **Covers:** UPK-19, UPK-68, UPK-101, UPK-105, UPK-129, UPK-148, UPK-160; reports 44, 45; devbox reports 4, 81, 100.
- **Rust:** keep. These are product rulings: port them as scarf config with tests, and drop none silently (README: removing a feature is a proposal to Brian).

### 19. PRs offers every PR verb
- **Invariant:** Every PR read and write an agent needs (find, view, diff, logs; edit, reply, review, merge, close, request review, dismiss, attach) is a station action. A move to or from Workers posts its reason. A run keeps one progress comment, edited in place.
- **Where:** PRs scarf.
- **Covers:** UPK-57, UPK-58, UPK-61, UPK-176, UPK-185.
- **Rust:** keep (it replaced pr-tools and raw `gh`). Port the verbs with their scoping from group 5.

### 20. Notices go once
- **Invariant:** A condition that persists produces one alert per subject and reason, to Brian and the keeper, within minutes, plus a wake when it clears; never one per retry. A new question from an agent Brian isn't viewing raises a notice in Tend and in macOS.
- **Where:** core notifications; Safety/PRs outages; PRs auto-merge scope.
- **Covers:** UPK-76, UPK-78, UPK-90, UPK-130; report 53.
- **Rust:** keep. Dedupe on `(subject, reason)` in one notifier, not per station.

### 21. External reads degrade per item, not per pass
- **Invariant:** One bad read degrades only its own item, and the loop keeps the last good read. This holds for a head that moved mid-read, garbled gh JSON, a session gone mid-tick, and a failed bot answer; a CodeRabbit nudge is retried, and resolves on a rate limit. A read that stalls skips its own item for the pass, and the log names the step and item it stalled on. Text is clipped at a character boundary, so an emoji at the cut never reaches gh as a broken string.
- **Where:** PRs scarf (store/tick).
- **Covers:** UPK-01, UPK-92, UPK-146, UPK-168, UPK-226, UPK-236, UPK-192; devbox report 131.
- **Rust:** keep. Make the tick `fold` over per-item results, so one `Err` cannot fail the pass by construction.

### 22. Monitors
- **Invariant:** A monitor can wake a resting session at a time, on a schedule or per PR head. Its commands go through the agent's admission: a refusal names what is allowed, and `timeoutMs` also bounds Safety's judgement. Credentials are read in the station, not through a shell Safety refuses. Active monitors show on the worker's board, and a firing shows as one quiet line.
- **Where:** core monitors; Workers.
- **Covers:** UPK-18, UPK-113, UPK-119, UPK-174, UPK-197; devbox reports 22, 38, 55, 94, 95, 96, 128.
- **Rust:** keep.

### 23. Pantry databases
- **Invariant:** A leased database is usable and owned. Template files are readable by the services, the seed runs in the worker's own shell environment, port blocks are probed and skipped when taken, a session holds up to 3 named leases (`fresh` gives a clean seed), a gone holder's database stops after a grace and its lease is released, and failed databases are cleaned. The page shows only real database trouble. A lease whose holder Tend confirms gone is released, and the disk wait may free a running database nobody leases. A fresh named lease is seeded like main and answers with its own env file. A failed start names its cause and the pool's state. A request that fails leaves the caller's existing database and its env file as they were. A shared lease's answer names any migrations it holds that the caller's checkout lacks, and points to `fresh`.
- **Where:** Pantry scarf.
- **Covers:** UPK-06, UPK-15, UPK-28, UPK-95, UPK-100, UPK-102, UPK-190, UPK-193, UPK-228; devbox reports 11, 33, 44, 50, 56, 64, 74, 118, 132.
- **Rust:** keep. Pantry's lease release on a gone holder (UPK-95) should subscribe to session end, not poll.

### 24. Clones and disk reclamation
- **Invariant:** Every clone has a live owner or is freed. Clones of archived, ended, merged or unnamed workers are freed; tool output does not count as the owner's. Interrupted temp folders are swept. A kept clone names the path that kept it, and one Tend cannot verify is kept with its reason. The worktree root has no dot-folder in its path, so a repository's own ignore rules never match a clone's absolute paths.
- **Where:** core, workspaces; Workers, PRs and Upkeep archive on merge or finish.
- **Covers:** UPK-51, UPK-52, UPK-53, UPK-55, UPK-93, UPK-98; devbox report 57.
- **Rust:** redo. TS sweeps per station after the fact (270 clones once, 262 GB another time). Tie clone lifetime to the session record in core (a drop-guarded owner), so scarfs do not each reimplement reclamation.

### 25. Boards and workflows
- **Invariant:** A workflow is code, and its widget is drawn from that code and its run, never edited as a separate shape, so a deleted step can never keep spawning (D33, A25). A Tendy started by a workflow step gets its stage brief and hand-off, on the previous stage's branch. A draw that clashes on revision re-reads and redraws. Page elements can link to sessions. Pages reflow and never render as an empty image.
- **Where:** core, boards, workflows.
- **Covers:** UPK-16, UPK-17, UPK-22, UPK-99, UPK-110, UPK-189; devbox report 15.
- **Rust:** keep.

### 26. Questions for Brian
- **Invariant:** Every question to Brian is a board ask that carries enough to backtrack. Asks and half-typed answers survive a dropped connection. Each ask opens its agent and board, and filters through ⌘K. A sign-in address shows a link, and a failed auto-open is not final. Every press on a card works or names why the asker is gone, replaced or out of reach. An ask its raiser no longer needs is withdrawn by that raiser, with why; answers drafted on a board go out with its comments in one Send.
- **Where:** core asks + app.
- **Covers:** UPK-97, UPK-132, UPK-134, UPK-145, UPK-164, UPK-175, UPK-194, UPK-217; devbox report 116.
- **Rust:** keep. Render client state as last-known-good plus a connection flag. Never swap the surface to `failed` on a read error (UPK-132).

### 27. App surfaces
- **Invariant:** One shared primitive per UI concern, and no page draws its own: one filter library in ⌘K and the Filters button, saved per page by the daemon; menus truncate with a tooltip; code blocks have Copy; the tab strip keeps the user's scroll. A list status is words, with amber only for "needs you". The sidebar shows only the path to the selected row. A project lead is a desk and a board.
- **Where:** app / component catalog; PRs view.
- **Covers:** UPK-34, UPK-37, UPK-72, UPK-108, UPK-115, UPK-154, UPK-156, UPK-161, UPK-163, UPK-209, UPK-216; report 50.
- **Rust:** redo by construction. The fixed component catalog (README phase 3) is the "one primitive" rule, so build these into catalog components, not per-page code.

### 28. CLI and input shapes
- **Invariant:** `tend call`/`tend action` refuse stray arguments. A refused input names the shape the action takes now (sessions keep stale cached schemas). A verb's input offers only the values the caller's current work can use (a report outcome its work cannot file is not offered). Every press that exists only in the app has a daemon verb (`updates.install`/`switch`).
- **Where:** core, wire/CLI.
- **Covers:** UPK-24, UPK-60, UPK-69; reports 9, 10, 47, 80.
- **Rust:** redo. Generate the CLI from the wire types (clap derive with `deny_unknown_fields`), so stray input cannot be dropped and every verb has a CLI form.

### 29. Builds and updates know what is running
- **Invariant:** A landed fix is marked installed as soon as the running build contains its commit. A prepare that cannot read the running build names why (a typed failure) and tries again at the next check.
- **Where:** Upkeep scarf + core build identity; updater (N3).
- **Covers:** UPK-33, UPK-231; report 17.
- **Rust:** keep. Expose the build's commit set from the daemon.

### 30. Who holds a work item is read from state, not from a moment seen
- **Invariant:** A spawn and the record of its holder are one step, written even if the pass is cancelled after the spawn; a live session already named for the item is adopted, never doubled. A holder that went idle without reporting is settled from what is true now (idle, unreported, quiet for 10 minutes): a push after its brief settles as pushed, an unmoved head asks Brian once and stops further briefs.
- **Where:** plan tools (T6) and the unblock ladder (T5).
- **Covers:** UPK-179, UPK-180; devbox report 71.
- **Rust:** redo. TS settled a worker only when the roster read caught its running→idle edge, and wrote the holder only when the pass was still live. Make settle a function of the current state evaluated every pass, and make spawn-and-record one transition.

### 31. Stored records are valid by construction
- **Invariant:** What a store keeps is the value it sends (a filing's title clipped to the limit, not the raw request). One unreadable record is dropped with one warning; only a wrong version or file shape refuses the file.
- **Where:** tickets tool (T7); every store over D1.
- **Covers:** UPK-191; devbox reports 123, 127.
- **Rust:** redo. Build the stored value only through its validating constructor, and decode a collection item by item, so one bad record cannot take the store (and every call behind it) down.

### 32. The hot path reads each thing once
- **Invariant:** A busy daemon names what held it. Nothing is re-read, re-encoded or re-sent because something unrelated changed: a session is told its tools changed only when its own list did, a list answer is `Unchanged` for a caller already at its revision, an ended session's record and mail live in its own part and leave the live document, and archiving one session writes only that session. A commit re-serializes only what changed, settled work is indexed per route once per revision, a session's sent turns are read once, and a transcript read decodes each row once.
- **Where:** core, state (D1), runtime (D3), turns (D5), diagnostics (D7).
- **Covers:** UPK-212, UPK-224, UPK-234; R-356 (tool-list re-reads on every board change, 1,400 a minute at peak); R-359 (a 12 MB archive of 747 ended sessions, 7 MB of it inline mail, re-encoded on every archive and sent whole by `sessions.archived` 21–48 times a minute).
- **Rust:** keep the indexes and the stall watch. Hold them with tests that count work over a large fixture (300 PRs, 3,300 settled assignments): bytes handed to `Files::write_atomic` per commit, rows decoded per transcript page, reads per revision. A manual clock measures no time, so wall time is a criterion bench in a non-gating lane.

### 33. Guidance reaches the model on every program
- **Invariant:** Group F: every guidance item reaches the model on every program, Pi included, and names where that program's MCP client puts Tend's tools. `files.give` names its trigger: whenever you would point the person at a path on your machine, give the file.
- **Where:** core, program ports (C6, P1–P4).
- **Covers:** UPK-195, UPK-232.
- **Rust:** redo as group F says: one presence owner every adapter renders, checked by the contract suite.

---

## Set aside: TS-only, or dropped by a ruling

| Ticket | Why it does not carry over |
|---|---|
| UPK-30 | Copying `examples/stations/brian` into the ai-sharing setup; ported stations compile into the daemon. |
| UPK-36 | Stale Vite/React visual fixtures for the PRs page. |
| UPK-38 | `check-station-rules`, the TS station-rules analyzer, could not see through factories. |
| UPK-67 | Setup-carry shell script wrote through `~/.pi` symlinks into a git checkout. |
| UPK-70 | Flaky `bun test` race in `conversation-host.test.ts`. The general rule (wait for the event, never assert before it) is already in `inject-io-interfaces`. |
| UPK-79 | Builders skipped repo-wide `bun test` gates that read station source. |
| UPK-81 | Brittle wording assertion in a `conversation-host` test. |
| UPK-83 | Pruning low-value tests in the TS suite. |
| UPK-84 | Bun test gate sharding and rerun of a flaky file. |
| UPK-85 | Bun tests leaking temp dirs into a shared `$TMPDIR`. |
| UPK-86 | Bun shard isolation, measured. |
| UPK-96 | `sync-setup` runs station tests through the Bun shard runner. |
| UPK-120 | Station `.d.ts` types carried per build for the setup sync's type-check. |
| UPK-169 | `sync-setup` and unsynced lib files in the ai-sharing checkout. |
| UPK-181 | Workers and workflow sub-Workers asking for a PR's lease. PR leases are dropped (port-rebuild drop-leases). The grant-drift half is group 4. |
| UPK-183 | The PRs page's lease line and Give/Grant/Deny presses. PR leases are dropped (drop-leases). |
| UPK-199 | Install-gate Bun tests that timed by a busy Mac's speed. TS tooling; the rule (inject the clock) is in `inject-io-interfaces`. |
| UPK-200 | The TS release script's push of the release commit onto a moved main. TS release tooling; the Rust app starts a fresh version line (N3). |
| UPK-207 | Wording of the station requests line, plus two TS gate flakes. The requests panel is dropped (drop-requests-panel). |
| UPK-210 | A hosted station's source sync across machines. Station hosting and reload are dropped; scarves compile into the daemon (rebuild-hosting). |
| UPK-211 | A PR lease following its holder's hand-off to Pull Requests. PR leases are dropped (drop-leases). |
| UPK-223 | The lock keeper woken for a lease contest that already settled. Leases and the lock keeper are dropped (drop-leases). |
| UPK-225 | One Bun test-core budget per machine for builders and the install gate. TS tooling. |
| UPK-233 | Surfacing a ladder that a station's fence refuses. Station fences become Home config; the surfacing is kept on D6 (modules F9). |
| UPK-235 | Folding ladder crossings into a station reload's one write. Station reload is dropped; one atomic write is D1's commit (rebuild-hosting). |

---

## Live reports not yet covered (2026-10-28)

168 live reports read (Mac daemon, builds alpha.90 to alpha.174): 154 covered by an UPK ticket, 14 open (12 grouped below, 2 TS-only).

Covered means a ticket's fix answers the report and the report was filed before that fix landed. Twelve covered reports (139, 146, 154, 155, 157–161, 164–166) are fixed only on main after the running alpha.174. Their tickets UPK-179, 182 and 184–189 come after the 178 grouped above: UPK-184 belongs in group 2, UPK-182 in group 6, UPK-188 in group 7, UPK-187 in group 10, UPK-185 in group 19, UPK-189 in group 25, and UPK-179 (one builder per case) is new. Reports 89, 93 and 94 were filed after their fixes (UPK-88, UPK-87), but by the log watcher before UPK-131, so they count old occurrences and stay covered. Report 83 and report 162 came back after their fixes and are listed below. Since then UPK-192 answers report 162, UPK-195 and UPK-232 report 153, UPK-198 report 168, and UPK-199 report 167; the Rust notes below stand.

A second pass on 2026-10-28 read the 47 reports no Upkeep ticket references (builds alpha.90 to alpha.189). Each is now named on the Covers line of the group that prevents it, in groups A–D below, or in the TS-only table at the end. Where a report showed a gap, that group's invariant grew by a sentence and the owning module in `modules.md` got the matching Must keep or Test.

A third pass on 2026-10-28 read the devbox's 141 reports (builds alpha.97 to alpha.189). Each machine numbers its reports from 1, so the devbox's are cited as "devbox report N"; a bare "report N" above is the Mac's. Upkeep tickets already answer 53 of them. The other 88 are named the same way: on a group's Covers line (often with a new sentence in its invariant and a Must keep or Test in `modules.md`), in group A, or in the table at the end. Some reports carry filings about other failures, folded in before UPK-73 (devbox reports 12 and 50); each filing was read on its own.

### A. Mail names only a session
- **Invariant:** Mail goes only to a session. Work for a role is a hand-off the stations resolve (to whoever holds the role, or waiting until someone does), and a question for the person is an ask; neither is mail, so nothing that is not a session can be mailed. An id that names no live session is refused once with a typed reason (`Gone` for one that ended, `Unknown` with the live sessions closest to it, `Unreachable` for one on a machine that cannot be reached). The same refused send from the same sender is one log group with a count. Test: mail a removed id and a truncated id 50 times each; each leaves one group with count 50.
- **Where:** core, mail.
- **Reports:** 7, 129, 143, 156, 163 (5). They span alpha.127 to alpha.174 and continued after UPK-20 and UPK-151; UPK-182 covers only the remote half of 156. Devbox report 23 is the same gap from the other side: a Worker could not find the lead by role.
- **Rust:** redo. There is no address type: mail takes a `SessionId`, a role goes through `hand_off`, the person through `ask`. The TS gap came from one `to` string that could mean any of the three.

### B. One bad read still fails the whole pass
- **Invariant:** A failure while reading outside data, or another scarf's data, belongs to its own item, whatever its message says. A decode error from an external tool (bad UTF-8, a bad escape, cut-off JSON) shrinks or skips that item. A scarf never parses another scarf's state file; it asks the owning scarf through a typed read, so a shape change there cannot stop its loop. Test: feed the PRs tick one item with invalid UTF-8 and the Backlog tick a roster with one unknown entry; both passes finish, and the bad item is reported once.
- **Where:** PRs scarf (external tool reads); Backlog to Workers (roster read).
- **Reports:** 162 (alpha.174, after UPK-146: the fix matched error text, and a new encoding error got past it), 97, 145 (3). In 145 a loop failed every pass on a session that no longer exists; a reference to a gone session is that item's `Gone`, never the pass's failure.
- **Rust:** redo group 21's fix. Classify read failures by type (`ReadError::Decode`/`Timeout`/`Shape`), never by matching stderr text. Cross-scarf reads go through the owner's API.

### C. Revive and move skip the delivery seam
- **Invariant:** A boot revive and a move back to a returned agent deliver their prompt through the same delivery path as any message. That path queues behind a running turn the way the transport needs, and prepares every launch input the session needs before it relaunches. If either cannot happen yet, the session waits in a state it can recover from, with no error loop. Test: move a waiting conversation to an agent mid-turn, and nothing reaches it until its next real turn, which its notice goes first in (Brian, 2026-11-03: a move's notice never spends a turn). Revive a session whose launch inputs were never written, and they are written, or the session is parked with its reason.
- **Where:** core, sessions/turns (with group 8).
- **Reports:** 168 (alpha.174), 1 (alpha.90, not seen since) (2).
- **Rust:** redo. Model revive and move as a delivery whose mode comes from the transport's capabilities (`queue`/`followUp`/`steer`), not as a separate prompt call.

### D. Cancellation regressions on paths a fix did not reach
- **Invariant:** Group 7, for every hook kind. A scarf's health run ends within the grace after cancellation, as its pass does. A call forwarded to another machine carries the cancel across the link, and its remote scope ends within the same grace.
- **Where:** scarf runtime; Upkeep.
- **Reports:** 83. Filings on 10-27, after UPK-111 landed, show the Upkeep health run overrunning the grace again; 182 and 183 are action calls forwarded to the devbox that outlived the grace (3).
- **Rust:** covered by group 7's structural cancellation if health runs are scopes the runtime owns. Add a single cancel test table over every hook kind (pass, health, action, judge, core call, forwarded call), so a new kind cannot be missed.

### E. Authored checks get explicit first-run input
- **Invariant:** A monitor's first check receives an explicit "no previous result", never an absent value. A check that throws when it is added is refused to its author with the error and the line, and is not logged as a station failure.
- **Where:** core monitors; Workers.
- **Reports:** 92 (1).
- **Rust:** keep the check API, with `previous: Option<Previous>` in its signature. Run the first check at add time, so the refusal reaches the author while the author is still there.

### F. Agent guidance reaches every program
- **Invariant:** Every guidance item Tend gives agents (for example, "give the person a file with `files.give`, never a path on another machine") reaches the model on every program (Claude Code, Pi, Codex) through one presence seam. Test: for each program, check that its launch carries each guidance item.
- **Where:** core, conversations/agent presence.
- **Reports:** 153 (1).
- **Rust:** redo. Keep presence text in one owner that every program adapter must render. Today it rides in MCP server instructions, which some programs do not show the model.

### Open, TS-only
| Report | Why it does not carry over |
|---|---|
| 85 | Station code called a session verb that the running daemon did not have yet (station and daemon versions out of step). Ported stations compile into the daemon. |
| 167 | Install-gate tests depended on a wall-clock budget and on a slow property test under load. The rule (inject the clock) is already in `inject-io-interfaces`. |
| 46 | The setup carry rewrote tracked paths in a person's git checkout into links. Tend never changes a program's setup and carries only Tend-owned state (port-rebuild, the carry run lines). |
| 48 | A TS install-gate test that timed by real time under shard load. TS tooling; the rule (inject the clock) is in `inject-io-interfaces`. |
| 147 | Builders' station sync into the setup checkout left new shared files uncommitted. Station sync and the setup carry are dropped; scarves compile into the daemon. |
| 188 | The Retrospective loop ignoring its stop signal. Retrospective is dropped (fix-retro); the cancel rule for every other loop is group 7. |
| 201 | A ladder-crossing write after a station reload broke the TS atomic-reload test. Station reload is dropped; one atomic write is D1's commit (as UPK-235). |
| devbox 25 | Not a Tend fault: an ADR review verdict filed through `reports.file` as its output. Nothing to carry. |
| devbox 59 | Station code called a session verb the running daemon did not have yet, as Mac report 85. Ported scarves compile into the daemon. |
| devbox 106 | A PR lease still held after an accepted `pushed` report. PR leases are dropped (drop-leases); a holder settled from current state is group 30, and a Tendy wears one scarf, so it shows under one owner. |
| devbox 108 | A held fix that could not be pushed because the lease sat with another session. PR leases are dropped (drop-leases). |
| devbox 129 | A PR lease stuck after a hand-off to Pull Requests, as UPK-211. PR leases and the lock keeper are dropped (drop-leases). |

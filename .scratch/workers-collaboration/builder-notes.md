> **STATUS: COMPLETE 2026-08-13 — kept as history.** The build these notes
> steered is committed (`44f59213`, merge `00d44c2d`). Open flags moved to
> `docs/ui-reimagine-handoff.md` and `sdk-firmness.md`.

# Builder notes — workers collaboration implementation

Working notes for the one builder session. Evidence lives in
`.scratch/rebuild/progress.md`; this file holds seam facts and pinned
decisions so later arcs (and post-compaction context) do not re-derive them.

## Decisions Brian confirmed at kickoff (2026-08-12)

- Editable personal-config source = local `~/dev/ai-sharing/brian-setup`
  (pulled to `e40be9e`). The dev-brian copy under `~/beehive/...` is a
  read-only comb; `~/.local/share/brian-setup/pi-profile/` is a deployed copy.
  Four dirty local pi files parked in ai-sharing stash
  `workers-collab: local pi files superseded by devbox push` — the stashed
  bootstrap `tend` profile + README "Workflow Profiles" section are NOT in the
  pushed tree; reconcile during Arc P.
- Personal contexts are symlinked into `~/.config/tend/contexts`; in-place
  edits may break the installed 0.1.8 app until cutover — accepted.
- Lifecycle remove-hook failure: speakable refusal to the caller only, no new
  FRAME_KINDS entry. Workers context draws its own cleanup failures.
- Mail bounds (in law): body ≤ 16 KiB; mailbox ≤ 1,000 msgs and ≤ 1 MiB
  (reduced from 4 MiB — whole-document persist cost); send refuses when full;
  pages ≤ 32; snapshot summary `mail: {revision, count}`; await default 10 min,
  max 2 h per call.
- Subagent strategy: Opus implements well-defined arcs; Fable (this session)
  reviews every diff, runs gates, writes progress entries.

## Seam map (verified by exploration pass, 2026-08-12)

### Catalogue / SDK

- `src/tend/index.ts`: `Tend` interface; `TendVerbName` = mapped type over the
  interface minus `TendLifecycleOnlyKey = "manage"`; `TEND_TOOL_DEFINITIONS`
  (`as const satisfies readonly TendToolDefinition[]`) with compile pin
  `Exclude<TendVerbName, DefinedTendVerbName> extends never`. NO `kind` axis
  today — B2 must add `kind: "verb" | "read"` and decide how reads join the
  `TendVerbName` derivation (reads live on the interface, so the mapped type
  will include them; split writes/reads via the descriptor kind + a
  type-level exclusion like manage's, or a second name union).
- `agent?: { omit }` marks direct-reach verbs (`sessions.kill`,
  `sessions.draw` today). `sessions.send` gets `agent: { omit: [] }`-style
  presence (target id stays explicit); messages/await get agent presence with
  own-inbox scoping enforced server-side, not by omit.
- Consumers: `procedures.ts` buildProcedures (`satisfies Record<TendVerbName,
  Procedure>`), userTools/agentTools maps, `daemon-server.ts`
  `agentDirectProcedures` set + `agentMayCall`, `tools` RPC, pi-extension via
  wire. App affordances in `ui/src/tauri-client.ts` ~975-995 are HAND-WRITTEN
  per verb (not derived).

### Landmines

1. `src/remote-routing.ts` ~260-280: HAND-MAINTAINED verb lists
   (forwardContext: draw/spawn; forwardSession: kill/revive/draw/archive/
   rename; special: move/archived/restore). A new verb/read is silently
   local-only unless added. B2 must add send/messages/await; B4 must check
   archive/restore forwarding still fits hook dispatch (hook runs on the
   HOSTING daemon of the owning context).
2. `src/state-document.ts` `decodeSession` uses `expectExactKeys` over 9 keys:
   any new SessionRecord field (mailbox, lifecycleOwner) MUST be decoded as
   optional (pattern: `updatedRevision` in decodeContext) or every existing
   document refuses boot.
3. `invokeCommand` (context-hosting.ts:543→ becomes invokeAction) passes NO
   caller to `run` — B1 adds it; `ProcedureCaller {kind, sessionId, contextId,
   token}` already reaches the resolver as `execution.caller`, and
   `requireUser(execution)` (procedures.ts:117) is the existing refusal
   helper.
4. Archive store = `document.archived` in the one state document; archived
   records are full SessionRecords (token/launch/cards kept) wrapped with
   contextId. Mailbox on SessionRecord rides archive for free; kill drops it.
5. `runArrival` (session-host.ts:1309 → context-hosting.ts:519 via
   HostingPort/wireHosting in daemon-sidecar.ts ~268) is the precedent for
   session-host → context-closure dispatch; B4's lifecycle hook wiring
   mirrors it but is AWAITED and fail-closed (arrival is fire-and-forget).
6. `archiveSession`/`killSession` (session-host.ts 1351/1045): terminal
   custody via `throughAdapter(adapter.kill, {lease, compensate:
   markTerminalDead})`, then ONE writer.write with incarnation/owner/token
   recheck at commit. B4 inserts hook dispatch between custody stop and the
   write; restore (1427) is document-only and gains the restore hook before
   its write.
7. Starting-identity rule: only plain `tools` discovery may ride a
   provisional identity; everything else awaits the publication barrier.
   Mail reads with an agent credential must follow the durable path.
8. `context-build.ts` runtimeModuleSource: `Object.keys(tendSdk)` — new SDK
   exports (ActionSection, SessionLifecycleSection types, MessageAuthor,
   SessionMessage) are automatically importable once exported.
9. pi tool names: `piToolNameFor` dot→underscore+hash; namespace rename and
   new tools change projected names mechanically.
10. `tend/src/rebuild-plan.test.ts` ratchets the law text (updated Arc D).
11. Intentionally RED test (separate goal, preserve): daemon-sidecar.test.ts
    "SIGTERM bounds a real daemon even when admitted context code never
    settles". Judge bun by 0 fail otherwise; one hung file poisons later
    counts.

### Arc order

D done → N (delegated: Opus `arc-n-rename`) → B1 → B2 → B3 → B4 → W1 → W2 →
W3/F1/F2 → P → R → A. Serial where files shared.

## B2 design core (lead's decisions, 2026-08-12)

- Storage: `SessionRecord.mail?: { revision, bytes, messages: [{id, revision,
  from, body, createdAt}] }` — decoded as OPTIONAL (doc compat), absent ≡
  empty. Wire projection REQUIRES `mail: {revision, count}` on live snapshots
  (default 0/0), decoder strict; archive keeps mail (rides SessionRecord);
  kill drops with record; move rides (session record moves whole).
- send: verb through the one writer; author stamped at the boundary — wire
  agent → {kind:"agent",sessionId}, no token → {kind:"user"}, context handle →
  {kind:"context",contextId}. Bounds enforced in the pure update: body ≤ 16 KiB
  (TextEncoder bytes), mailbox ≤ 1,000 msgs and ≤ 1 MiB retained — over ⇒
  speakable refusal (approved backpressure; reading never frees space, mail is
  bounded conversation, not a log). Retry dedupe = existing invocation store.
- messages: read procedure; agent scope = own inbox (id omitted ⇒ own; other ⇒
  refusal); user/context = any. Ascending revision, afterRevision cursor,
  limit default+max 32, answers {messages, nextRevision}.
- await: waiter registry OUTSIDE the document, driven by writer.subscribe
  (event-driven, no polling, no writer occupancy). Predicates: own-inbox
  revision > afterRevision (agent), any session lifecycle until
  resting|alive|gone (gone = absent from live doc). timeoutMs default 10 min,
  clamp ≤ 2 h. Wakes: mail/lifecycle/timeout/cancel (request abort)/shutdown
  (server stop resolves or force-closes all parked awaits — must never block
  retirement). Handle-side awaits tie to activation revocation.
- Catalogue: TendToolDefinition gains kind: "verb" | "read"; type-level
  TendReadName = "sessions.messages" | "sessions.await"; TendVerbName excludes
  reads + manage; compile pins: 10 verbs kind verb, 2 reads kind read;
  buildProcedures satisfies Record over both.
- remote-routing (landmine #1): add sessions.send to forwardSession;
  sessions.messages forwards unary; sessions.await forwards with per-call
  deadline override (timeoutMs + margin) on daemon-channel-client — its flat
  5 s unary deadline would kill parked awaits.
- Starting identity: mail procedures are authority-bearing — always await the
  publication barrier (only plain `tools` rides provisional identity).

## W1 accepted facts (2026-08-12, from the implementer's report + lead verification)

- Roster: `${XDG_STATE_HOME||~/.local/state}/tend/workers/roster.json`,
  {"version":1,"entries":[...]}, plan-§5.2 shapes verbatim; O_NOFOLLOW reads,
  owner/mode/nlink checks, temp+fsync+rename, serialized read-modify-write.
- Shared workspaces in SEPARATE namespace `workers-shared` (deterministic
  slot per repo+branch) — reclamation scans only the isolated `workers` root;
  structural "shared paths are never deleted".
- Pending intents retained forever until W2's cleanup reclaims their clones.
- supervisor = origin sessionId iff background-by-agent; root inherits
  transitively to nearest frontline; depth cycle-safe capped.
- migrated: conversations stay out of roster AND out of ungrouped.
- FLAGS: (1) roster concurrency window if a second context instance writes
  (add O_EXCL lock when Arc R wires other contexts to workerDelegation);
  (2) inspect repairs the roster (not a pure read); (3) no committed
  personal tsconfig — gate uses ephemeral mirror of examples/tsconfig with
  paths to michiadas sources (consider committing one to brian-setup later);
  (4) brian-setup/tend is untracked in git — recommend Brian commits it.

## W2 accepted facts (2026-08-12)

- cleanup.json beside roster.json, same private-list discipline; intents
  unique by slot, sessionId now OPTIONAL (pending entries).
- settle() = TWO atomic writes (roster.archived → drop intent); crash between
  is safe (re-drain no-op). Future O_EXCL lock must cover BOTH files.
- discardPending: user-explicit dismiss-by-slot only; sweep never touches
  pending entries. dismiss({sessionId} XOR {slot}) → {sessionId: string|null}.
- Reclamation reaches ONLY ISOLATED_NAMESPACE; workers-shared unreachable
  from every path (tested).
- Supervisor loss: keep tree while frontline head present; own root only when
  head gone. inspect/reconcile drains cleanup queue (side-effecting read).
- Loop draw has NO unread count (deliberate); inspect joins exact mail
  summary by paging the public read. outcome never synthesized — reports are
  mail. Personal suite 62/0 baseline for W3.

## Brian's W3 design direction (2026-08-12, BINDING — supersedes plan §8
## rendering suggestions and W2's plain rendering)

- FOLDERS not trees: frontline card CONTAINS its background descendants,
  collapsed by default, click to drill in; recursive; region stays compact
  (top level = frontline peers + goal groups only).
- NO role text labels anywhere — role conveyed structurally (top-level =
  frontline, folded-inside = background). Strip verbose summaries/chips
  ("frontline", "conversations on other sessions", etc.).
- NO unread/mail counts in the Workers region; the B3 default-card quiet
  affordance is the only mail entry point (unchanged, core-owned).
- Visibility invariant AMENDED for Arc A acceptance: every session must be
  visibly REACHABLE (collapsed folder shows a visual containment cue; one
  click reveals) — not rendered flat. No hidden sessions still holds.
- Cleanup failures stay explicit (errors, not noise).

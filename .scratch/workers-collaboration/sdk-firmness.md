# SDK firmness review — 2026-08-12

Question under review, per Brian's amendment: **can the public Tend SDK
support everything this plan asked for**, with UI treated as user
configuration built later? Evidence is the landed arcs D/N/B1–B4/W1/W2, the
descoped-but-landed W3 folder view, and their gates (core Bun 1399/5/1-RED,
Rust 72/0, personal suite 79/0 at descope, five personal contexts + views
building through the real context-build).

## Verdict

**Yes, with one honest future risk (mailbox ceiling) and three known,
designed-around limits.** Every behavior Brian asked for maps to a shipped
public mechanism proven by tests, and the strongest single piece of evidence
is negative space: the complete Workers collaboration model — roster, two
roles, delegation, inspection, messaging, waiting, cascade, disk
reclamation, restore, and the folder UI — landed **without a single change
to the SDK, wire, or components beyond the law's approved amendments**. Two
implementer sessions independently reported "no core gaps found."

## Behavior → mechanism → proof

| Asked for | SDK mechanism | Proof |
|---|---|---|
| Discover and draw work without starting it | loop + `draw`; "Observation is not execution" doctrine | law §11; templates object-first (§13); Arc R converts Brian's copies |
| Explicit user actions start work | `access: "user"` refused at boundary AND omitted from agent tools; `ctx.caller` from wire truth | B1 walking-skeleton E2E (four matrix rows over the real socket) |
| Workers delegate (both roles, both roles) | agent-callable actions + `sessions.spawn`; userland roster | W1/W2 tests incl. beyond-ten no-refusal |
| Inspect peers (identity, state, workspace) | `ctx.sessions` + roster + `sessions.messages` read | W2 `inspect` with exact mail join; workspace stays roster-owned (approved decision 4) |
| Durable messages any time | `sessions.send` (tenth verb): author-stamped, bounded, no-revive, retry-deduped | B2 session-mail suite + two-agent E2E |
| Wait for replies / lifecycle | `sessions.await`: parked, event-driven, bounded (10 m default / 2 h max), cancel/shutdown-safe | B2 waiter-registry tests, leak assertions |
| Supervise: archive/kill cascades, clones reclaimed | `sessionLifecycle.remove` inside the ONE archive/kill path (custody → hook → commit, 60 s bound, fail-closed) | B4 four-way convergence E2E; W2 cascade + intent-queue crash tests |
| Restore reprovisions before revive | `sessionLifecycle.restore` before the record returns | B4 + W2 "restore reprovisions at the recorded path" |
| Move keeps identity, detaches from cascade | owner immutable on move; owner's handle cannot verb a moved-away session | B4 pinned; W2 moved-out detach test |
| No hard Worker cap | no core capacity anywhere; cap deleted from userland | W1 fourteen-delegation test |
| Collaboration survives restart | state document + roster/intents durable; reconciliation | W1/W2 crash/adoption tests; B2 mailbox restart semantics |
| Visible, attributable collaborators | every collaborator is a session; origins wire-stamped; mail authorship forge-proof | W1 origin tests; B2 `from`-in-body refusal |
| One SDK, no caller-specific paths | descriptor catalogue (10 verbs + 2 reads, four compile pins); single verb implementations | B2/B4 pins; B4 convergence |
| Default mail affordance | B3 droppable card (drawer, send, two voices) | B3 tests + both-theme browser pass |
| Flexible UI as pure user config | views are arbitrary React over `RegionProps` (sessions + facts + mail summary + dispatch) | **the descoped W3 folder rework: containment folders, drill-in, pending-card CTA, stop control — zero public-interface change, view builds through the pinned surface** |

## Gaps and risks, named honestly

1. **Mailbox ceiling (the one real future risk).** A mailbox retains at most
   1,000 messages / 1 MiB and `send` refuses when full — and nothing ever
   drains it while the session lives (the read cursor is client-owned;
   archive preserves, only kill deletes). A frontline coordinator alive for
   weeks receiving hundreds of reports **will** eventually hit the ceiling,
   and its collaborators' sends will start refusing. Bounded-conversation
   semantics are the approved design, but if daily driving hits this, the
   law will need a drain affordance (e.g. an owner/user-only
   `sessions.clearMail` verb or a retention amendment). Nothing blocks
   today; flagged for CP-3 observation.
2. **View imports are pinned** to `react`, `tend/ui`, and the exact lucide
   subset. Local modules bundle fine (W3 shipped `view-model.ts`), inline
   SVG works, but arbitrary npm cannot enter a view. This is a deliberate
   §8 property; the folder UI needed nothing outside it (a missing chevron
   was designed around). If Brian's later UI wants richer dependencies, the
   pin — core surface — is the seam to revisit.
3. **No cheap loop-side unread.** `ctx.sessions` (loop props) carries no
   mail summary; only the view's `RegionProps` does. A loop wanting mail
   facts must page `sessions.messages` per session (W2's `inspect` does,
   exactly). Fine at current scale; a `mail` summary on `ContextProps`
   sessions would be the one-line core amendment if a loop ever needs it
   cheaply.
4. **Card context-slot updates cost a writer write each.** W2/W3 draw the
   slot at spawn only and carry live state in the region — the right
   pattern; noted so nobody "fixes" it into a per-tick write storm.
5. **Roster concurrency window** (userland, not SDK): if Arc R makes a
   second context instance write the shared delegation state, an O_EXCL
   lock must cover roster.json AND cleanup.json (two-write settle order).
   Recorded in builder-notes; bind it on Arc R.

## Still open in the plan (non-UI, unchanged)

Arc P (Tend-profile Pi subagent removal — SDK-independent, profile code in
brian-setup/pi), Arc R (object-first reactive personal contexts on the
already-firm B1 surface), Arc A (functional live E2E — the final SDK proof
under a real daemon, devbox, and restart; the §2.3 "replacement before
removal" gate for daily-driving the tend profile rides on it).

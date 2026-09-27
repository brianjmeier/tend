# IR-01 — Revisit: a place for what needs you (an Inbox)

ID: IR-01
Status: needs-triage
Type: research
Created: 2026-09-23
Spec: [Inbox revisit](../spec.md)
Difficulty: M
Model: Opus 5.5
Effort: medium

## Why this ticket exists

Brian, 2026-09-23: "There's no inbox on main btw, remove it completely and
create a ticket to revisit the idea." The concept was removed from the backlog
that day (decisions.md, 2026-09-23). This ticket keeps the idea, its history
and its evidence together, so that bringing it back (or deciding never to)
starts from facts.

## History

**What it was.** Tend had one feed of "everything that needs you or came back,
across contexts and machines". It came from the Stage 2 design ("h6") and was
built on 2026-09-03 (`c2d9e83e`, "stage 2 context pages, inbox feed, archive
and settings").

- **The page.** `packages/renderer/src/shell/InboxPage.tsx` had All and Needs
  you filters, Today/Earlier buckets, unread marks, Mark read, Reply and Retry.
  Its entry points were a sidebar row, a rail icon and a phone Home row with
  an unread chip.
- **The feed.** The daemon (`apps/daemon/src/sessions/inbox.ts`) built it from
  four sources:
  1. sessions waiting on a question;
  2. mail addressed to the person (`to: {kind: "user"}`);
  3. rows a context published through its `inbox(draw)` projector;
  4. every failed `actions.<context>.<action>` invocation, shown as "launch
     failed" with Retry.
- **Record.** The state document kept first sightings, read marks and read
  copies for 7 days. Items rode the snapshot, and the verbs were
  `inbox.list` / `inbox.read` / `inbox.readAll`.

**Why it existed.** On 2026-09-05 Brian separated two interactions:

- **D-06:** "Inbox is agent → human attention → response; Mail is agent ↔
  agent". Brian also confirmed "Inbox" as the name (HR-02, 2026-09-05).
- **Read is not resolved.** Seeing a request did not answer it. The
  human-requests spec made the Inbox the home where an agent's question,
  permission request or anything else a context chose waited for the person on
  every device.
- **Declared attention (CFG-04-B, `3743843d`).** Attention was a row's
  declared fact, never a workflow word read by core.

**The 2026-09-09 evidence.** This was HR-03 as filed. The installed desktop
Inbox showed **37 rows under Today** while its header said **0 unread · 0 need
you**. Most rows were repeated `report` validation failures from Pull requests,
all labelled "launch failed". A `watch` rate-limit failure was there too, and
each row offered a Retry that would repeat the bad input. The Needs you filter
worked and said "Nothing needs you", but the page opened on All. The
mechanism: every stored failed invocation became a row (`failedLaunchItemsOf`),
the page defaulted to `all`, and the tests pinned that behavior. The
screenshots moved here from `human-requests/evidence/`:

![All: repetitive action failures](../evidence/2026-09-09-inbox/01-all.png)

![Needs you: empty attention queue](../evidence/2026-09-09-inbox/02-needs-you.png)

**What removed it, and when.**

- **2026-09-13.** A Codex "attention and messages" lane owned a ticket called
  HR-04 in its own backlog copy: remove the native Inbox. It removed the page,
  its model, the sidebar/rail/phone entries, the unread chip and the
  Inbox-only menu, read, reply and retry handlers (`0830cbb9`, "Remove native
  Inbox entry points for HR-04", PR #173, merged 2026-09-14 as `07ba1107`).
  Legacy `p:inbox` tabs prune to the resting stage. The lane's evidence file
  records "SDK-04 retired; HR-05 deferred" and plans a second slice, "HR-04
  backend/contract removal". That slice never ran.
- **2026-09-13, `ad2e952e`.** Delivered mail became **Messages** in the
  transcript. The docs call the `inbox(draw)` projector "retained pending a
  future migration decision".
- **2026-09-23.** Brian: there is no Inbox on main. Remove it completely.

**What is still on main.** The whole backend: the daemon feed and its three
verbs, `inbox` and `inboxItems` in the state document and snapshot, the
protocol's `TendInbox*` and `INBOX_KINDS`, the SDK's `inbox(draw)` and
`StationInboxItem`, the kit's `InboxRow`, the example stations' projections,
visual fixtures, a native smoke test that still expects an Inbox button, and
docs (AGENTS.md, `docs/architecture.md`, `docs/rebuild-plan.md`) that
describe it as live. A separate code PR removes this residue. The inventory
(file:line, dead against still used under another name) was written on
2026-09-23 for the orchestrator that launches that PR.

## Problems it was meant to solve that still exist

- **An agent asks, and the person is elsewhere.** A question is a red mark on
  a row in one station. Without a cross-station place, the person must scan
  every station, or rely on the quick reply (ST-04) opening from the mark and
  the sidebar/⌘K `needs` state.
- **Failed actions.** Brian ruled on 2026-09-23 that a failed station action
  shows where it happened (HR-03). That covers a person's press. It does not
  cover a failure no one is looking at, such as a loop's action or an agent's
  refused report. The prs station already hit this: the refusal's only trace
  was a row in a feed nobody drew (`65474144`), and the station had to author
  a `refusal` fact onto its own row.
- **Cross-device attention.** On the phone, which is how Brian is away from
  the Mac, there is no single "what needs me across stations and machines"
  and no notification. HR-02 now answers a request where it appears on every
  device, but that assumes the person finds it.
- **Mail addressed to the person.** Mail sent `to: {kind: "user"}` is durable
  metadata with no surface.
- **Seen compared with resolved.** A row's `needs` mark is live state. Nothing
  keeps a short history of what was asked and answered.

## Tickets changed because of the removal (2026-09-23)

No ticket existed only for the Inbox, so none was deleted. Rewritten
without the Inbox, IDs kept:

- [HR-01](../../human-requests/issues/01-authored-request-reply.md): a durable,
  correlated request/reply. The request shows on the asking row or card, and
  "inbox projection" is no longer a path to trace.
- [HR-02](../../human-requests/issues/02-requests-surface.md) was "Resolve
  human requests across devices" (the Inbox page's presentation). It is now
  "Answer a request on every device, where it appears", blocked by ST-04
  instead of CFG-04.
- [HR-03](../../human-requests/issues/03-failures-where-they-happen.md) was
  "Stop flooding the human inbox with action failures". It is now "A failed
  station action shows where it happened", ready-for-agent. The evidence
  moved here.
- [SDK-04](../../sdk-generality/issues/04-life-marks.md) was "Inbox rows and
  life marks carry icon and tone". It is now life marks only, and the file
  was renamed from `04-life-marks.md`.
- [WC-04](../../workers-collaboration/issues/04-agent-mail-and-human-chat.md):
  mail against chat, without D-06's Inbox half.
- [CFG-04](../../configuration/issues/04-authored-presentation-facts.md):
  the attention criterion now covers session and navigation rows, not inbox
  rows.
- [ST-06](../../stations/issues/06-native-switches.md) and
  [ST-10](../../stations/issues/10-no-agent-context.md) no longer list Inbox
  rows.
- Specs and plans: human-requests, SDK generality, configuration,
  launch-decoupling (ST-03's "the Inbox is Tend's own surface, not a
  station"), success.md, sweep.md, implementation-passes.md,
  launch-priorities.md, prioritization-2026-09-22.md, and D-06 plus the
  2026-09-23 failed-action ruling in decisions.md.
- Notes only (history kept): the research reports, closing-proof-2026-09-23,
  the UX audit map, CS-05, CS-06, EFF-04, CA-05, DK-01, DK-09, SDK-05 and
  SDK-08 (whose "inbox" is the userland request queue, not this surface).

## Questions Brian would need to answer to bring it back

1. **Is a single place wanted at all?** Or is "answered where it appears"
   enough: the row's mark, the quick reply, the sidebar and ⌘K `needs`
   counts?
2. **What is admitted?** Choose among agent requests only, sessions waiting
   on a question, mail to the person, rows a station declares, and failures.
   Failures are ruled out for a person's press (HR-03), but are they in or
   out for unattended failures?
3. **Who decides admission?** Stations declare rows (the old `inbox(draw)`
   projector), or Tend derives rows from generic facts (a waiting question,
   mail `to: user`), or both. Tend "interprets nothing it is handed", so any
   derived source must be a generic fact.
4. **Tend's surface or a station?** ST-03 (2026-09-23) said Tend's own
   surface. Could it instead be a station built on the SDK that reads other
   stations' facts, for example through SDK-08's requests? That would keep
   core free of it.
5. **Read, resolved and history.** Only a live list of what is unresolved,
   or read marks and a kept history? If history, how long? (The old answer
   was 7 days.)
6. **Where it shows.** A page or tab, a sidebar section, a ⌘K section, the
   phone's Home, push notifications? And across machines: does a remote
   daemon's feed merge into it?
7. **Name.** Inbox, Needs you, or something else?
8. **Wake order.** What must exist first? HR-01's durable request is the
   likely prerequisite, and possibly HR-02 and ST-04 shipped and lived with.

## Acceptance criteria

- [ ] Brian answers questions 1–4 (and 5–8 if 1 is yes), recorded verbatim
  under Comments.
- [ ] If yes: a spec in this folder, with tickets filed and indexed. If no:
  this ticket closes as `wontfix` with the reason.
- [ ] Nothing here blocks the Inbox residue removal PR.

## Comments

2026-09-23 — Filed at Brian's request when the Inbox concept was removed from
the backlog.

2026-09-23 — The dead Inbox machinery was removed from main in
[PR #290](https://github.com/brianjmeier/tend/pull/290) (rebase-merged; main
`e35a31b0`). Inbox references went from 1,399 lines in 192 files to 631 in
135. The rest are a session's mailbox, the userland request queue, the icon and
the unread dot. A state-document step (2→3) drops old inbox data.

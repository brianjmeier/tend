# Day decisions to review

This is the initial rewrite of the 33 cards that were still marked open in the Day Rulings artifact. Brian has since answered many of them; [the current answer ledger](./answers-2026-09-27.md) supersedes the recommendations below. Keep its 63 saved answers and stable `qNN` identities. A question marked **settled** or **superseded** must not continue to count as waiting for Brian.

The [interactive visual review](./questions.html) compares how each option changes the interface or user flow and the architecture behind it. Its choices save separately in the browser; it does not alter the original artifact.

## Settled by later answers

- **q45–q50 · Repositories:** Keep all six answers already recorded in the artifact. In particular, Day reads Workers' managed repository list; an attached repository survives Later; Attach remains undoable. Show repository controls and chips only when they add information.
- **q69 · Late Wrap up:** Automatically run Wrap up only when Day returns within one hour of its scheduled time. After that, on the same planning day, show Brian a choice to Wrap up now or keep today open. This is built.
- **Goal model:** The object is independent and named **Goal**; several can belong to one repository, any number of blocks or Workers can use one, and a block has zero or one.
- **Idea to Worker:** An Idea can start a conversation-only Worker without a Git repository. With exactly one managed repository, it can be selected automatically when a repository is needed; with several, ask which one.
- **Day surface:** Personal blocks and blocks with Workers share one proportional clock. The Worker desk opens beside Day. Needs-you work is prominent on Day and searchable in Day's ⌘K panel. Backlog-wide grooming, sprint planning and expected ticket dates are future Backlog work.

## Review now · Day planning and attention

1. **New · Goal or North?** **Answered: Goal** everywhere, including Day, Worker briefs and proposals. The current legacy North data model still needs migration.
2. **q64 · Bring back after its old time passed.** When a back-burner block returns, should Day put it at the first free time today or restore its past span? **Recommend: first free time**, while preserving its original span in Log. If there is no free time, leave it beside the plan for manual placement.
3. **q68 + q82 · Crowded clock and Wrap up.** Replace both old two-column questions with one review of the [built crowded Day](./crowded.png) and [lower page](./lower.png). The single clock stretches its hour spacing enough for mixed personal and Worker blocks. Wrap up moves below the rail if its hour intersects a block; Later and Log follow the last content. **Keep this**, or say which placement/density should change. Neither old question blocks A12 as written.
4. **q83 · q84 · q85 · Needs you in a block with several Workers.** Should each waiting Worker keep the visible `needs you` word, while the parent shows the count and oldest wait? The top Needs-you list remains the direct route to review. **Recommend: yes; amber on the waiting Worker, plain parent headline.** This replaces the three separate readability questions.
5. **q67 · Wrap up's closure list.** Should old Later items join old back-burner blocks in the closure count? **Recommend: yes**, with each source named separately so the count can be understood.
6. **q70 · Reverse Skip tonight.** Should ⌘Z undo a Skip, or should Day offer a separate Un-skip action? **Recommend: ⌘Z reverses Skip** as one ordinary Day edit.
7. **q71 · Repeat Wrap up.** Once Wrap up ran today, can its manual press run again on work added later? **Brian chose: manual repeat is allowed; the timer still runs once.**
8. **New · Phone and iPad navigation.** **Answered and built:** phone uses one screen and Back returns from Worker to Day; a wide iPad can show Day and Worker side by side when two readable panes fit.

## Review when Goal and proposal work is built

- **q91 · Goal revisions and Undo:** Should approving or editing a Goal use the Goal's revision history rather than Day's ⌘Z stack? **Recommend: revision history**, with a clear Restore revision action.
- **q92 · Worker proposal scope:** A text block has no inherited Goal. May its Worker propose a new Goal or suggest attaching an existing one? **Recommend: yes, but approval never silently changes another block or project.** Brian chooses the Goal and attachment explicitly.
- **q93 · Suggested ticket:** **Answered and built:** a ticket suggestion remains durable and actionable after Goal approval; Brian files or dismisses it separately.
- **q94 · Proposal placement:** **Answered and built:** the proposal stands inline on Day. After approval, its ticket suggestion is a separate inline row.
- **q95 · Attention:** **Answered and built:** proposals and ticket suggestions count in Needs you and appear in Day's ⌘K.

## Later platform decisions · separate from Day layout

- **q73 · One planning zone:** One IANA zone sent from the device setting to every daemon, or a separate zone per host? **Brian chose: one value; Mac, phone, tablet and Linux can all be the device setting it.** Resolve in CFG-06.
- **q74 · PRS configuration:** The seven non-secret `PRS_*` values become station settings, not credentials. **Recommend: settings.** Resolve in WC-14.
- **q75 · Workers gcloud sign-in:** Leave its token in gcloud's store, recording why, or move it into a writable Workers credential? **Recommend: leave it in gcloud.** Resolve in WC-15.
- **q76 · Shared inference key:** Current Workers use their agent program's provider setup; Tend has no inference key. ST-16 would add a separate daemon inference endpoint, and ST-21 asks where *that new* key would live. **Defer q76 until deciding whether ST-16 exists at all.**
- **q80 · Log history across devices:** Should paging Log on the Mac also move the phone to the same day? **Recommend: each viewer pages independently.**

## Optional UI polish

The visual review keeps these in a collapsed topic. Each has its original choices and a recommendation; if unanswered, use the recommendation and show the built result later.

- **q72 · Drag preview:** Keep the preview at the block's own hours until a concrete usability problem appears.
- **q77 · q78 · q79 · q81 · Log polish:** A one-action row opens directly, hide future-only filters, jump to the nearest day with entries, and keep the current empty-state wording.
- **q86 · q87 · q88 · q89 · q90 · AFK polish:** **Answered and built:** undoable, named AFK on the rail; an ad hoc actual span grows until Back, a scheduled block keeps fixed planned hours while actual AFK can overrun, home glyph for Back, and no false meeting action. [See the flow and screenshots](./afk-block-flow.html).

## Agent-owned work

- **q65 + q96 · Test stability:** Engineering work, not a user ruling. Fix the desk filter flake and the full-suite timeout behavior; report evidence and keep these out of the product decision count.
- **q66 · Wrap up undo:** Keep it as one undo entry, as the plan already requires.

## Implementation follow-through from answered PR #338 cards

These were build tasks, not questions: use Workers' repository catalog; offer Change only when there is a meaningful choice; show a repository chip only when it disambiguates; preserve explicit attachment through Later. These are now built and tested. Conversation-only Workers without a repository remain a separate Workers launch task.

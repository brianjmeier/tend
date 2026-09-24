# PR #307 visual tour: every surface it adds or changes, 2026-09-23

Brian had not seen any of #307's UI. This folder is a complete tour of it on the
real app, taken after his 2026-09-23 rulings (A18 kept; a move takes the
conversation as it is; a program is shown by its icon, then its model, then its
effort).

## How it was taken

- **The app:** a daemon started from this branch (`681273f6`, the fix below on
  top of `f89f42e9`) with isolated state, the desktop renderer in headless
  Chromium over it (the runbook's live harness), and the real phone page served
  by the same daemon's phone gateway and paired with a code. Nothing ran against
  `~/.config/tend`.
- **Frames:** every surface is shot four ways. `desktop-light-*` and
  `desktop-dark-*` are 1440×900. `phone-light-*` and `phone-dark-*` are 390×844 at
  device scale 2, touch on. Dark is the system appearance, which Tend follows.
- **Programs:** deterministic stand-ins, no model and no network.
  - `pi`, `claude`, `codex` and `opencode` on the daemon's PATH run the acceptance
    suite's `fake-pi`, `fake-claude`, `fake-codex` and `fake-opencode`.
  - `fake-agent` is #307's own test program (`tend/testing`), copied into the
    tour's context because a running context may not import `tend/testing`.
  - Three authored programs show the menu's other states:
    - Acme agent brings its own mark (a triangle) and a status command that says
      *signed in*.
    - House agent has no mark (it wears **H**) and a status command that says
      *signed out*.
    - Kimi CLI is not on the PATH.
  - Each peer answers `You said: <the whole message>`. So after a switch, the
    reply shows the history envelope that Tend carried to the new program.
- **Contexts:** two, both in `tour/contexts/`.
  - **Chats:** agent pi, with every other program in its catalog.
  - **Claude desk:** agent Claude Code.
  - Workers is the shipped one, customized with `program: "claude-code"`.
- **Scripts:** in `tour/`.
  - `world.sh` sets up the world and `seed.sh` seeds the conversations over RPC.
    Setup is the only thing done over RPC. Every surface shown is driven in the
    UI.
  - `drv7.mjs` is the driver and `tour1.mjs`…`tour8.mjs` are the steps.
  - `capture-output.txt` holds each run's printed facts: the trigger's
    `aria-label` and `title`, the line's text, the switch notes' sentences, the
    refusals verbatim, and the "Sending…" box.
- **Section 11** was taken later, at `ae9b7392` (after the fixes `8c9040a0`,
  `1eabace4` and `ae9b7392`), in a fresh world from that head. The same kit
  and driver were used, with the phone page rebuilt from `ae9b7392`. The world
  is `world.sh` with `TEND_KIT` set to a copy of the kit whose contexts' work
  folder is that world's (state `r9`). `seed11.sh` seeds it, `batch11.sh` runs
  it, and `tour9.mjs` and `tour10.mjs` are its steps.
- **"Sending…":** the acknowledgement is too quick to see against a local daemon.
  For the answer-card shots, the driver holds the page's
  `POST /v1/rpc/sessions.respond` for 3 s before letting it through unchanged.

## The tour

| # | Surface | Files (each in 4 frames unless noted) |
|---|---|---|
| 01 | **The provider control on the composer, for each program:** `[mark] [model] [effort]` and nothing else. The name is only the trigger's tooltip and accessible name (`Provider: Pi` / `Pi`, see `capture-output.txt`). pi `π Fake Pi high`, Codex `gpt-5.3-codex medium`, OpenCode `Echo`, fake-agent and Acme `Fake 1`. The OpenCode, fake-agent and Acme peers report no effort, so none is drawn. | `*-01-control-<program>.png`, `*-01-control-<program>-zoom.png` for `pi`, `claude-code`, `codex`, `opencode`, `fake-agent`, `acme-agent` |
| 02 | **The Provider menu's availability states:** each row wears its mark. Shipped programs read *Installed* (none has a status command Tend may run). Acme agent (custom mark, signed in) is ready with no line. House agent (no mark, **H**) is *not signed in* with its sign-in sentence. Kimi CLI (**K**) is *not installed* with its install sentence. Blocked rows are dimmed but still reachable. | `*-02-provider-menu.png` |
| 03 | **The model and effort pickers** (Codex, pi). | `*-03-model-picker-codex.png`, `*-03-effort-picker-codex.png`, `*-03-model-picker-pi.png`, `*-03-effort-picker-pi.png` |
| 04 | **Switching a live conversation between programs, and the transcript's switch note.** One conversation moves pi → Claude Code (desktop light) → Codex (desktop dark) → OpenCode (phone light) → pi (phone dark). The note reads `[from mark] model effort → [to mark]`. Its sentence is the accessible text: *Switched from Codex to OpenCode. OpenCode gets this conversation's earlier history with your next message.* | `*-04-switch-before.png`, `*-04-switch-menu.png`, `*-04-switch-note.png`, `*-04-switch-answered.png`; videos `desktop-light-04-switch.webm`, `desktop-dark-04-switch.webm`, `phone-light-04-switch.webm`, `phone-dark-04-switch.webm` |
| 05 | **Branching from an earlier message:** "Fork from here" on the person's second message. The branch is its own conversation on the same program, holding the first exchange, with "second question" back in its composer. | `*-05-branch-offer.png`, `*-05-branch-after-press.png`, `*-05-branch-opened.png`; video `desktop-light-05-branch.webm` |
| 06 | **Answering a provider's cards,** with the "Sending…" acknowledgement: Claude Code's `can_use_tool` permission and its `AskUserQuestion`, and Codex's command approval and its `requestUserInput` question. Each shows the card, then *Sending…* with the controls disabled, then the settled answer (*You allowed it.*, *You chose: Apples*, *You accepted it.*). | `*-06-claude-code-permission-{card,sending,answered}.png`, `*-06-claude-code-question-{card,sending,answered}.png`, `*-06-codex-permission-{card,sending,answered}.png`, `*-06-codex-question-{card,sending,answered}.png`; video `desktop-light-06-answer-cards.webm` |
| 07 | **A moved conversation keeps its program in a station whose agent differs, then is revived.** A pi conversation goes to Claude desk (agent Claude Code) through ⋯ → Move to… and keeps `π Fake Pi high`. Tend restarts, the conversation is revived on pi at boot, and pi answers `You said: are you still pi?`. For contrast, Claude desk's **+** starts a new conversation on Claude Code (`✳ Sonnet`). | Flow (desktop light, phone dark): `*-07-move-before.png`, `*-07-move-verbs.png`, `*-07-move-destinations.png`, `*-07-moved.png`, `*-07-restarting.png`, `*-07-revived.png`, `*-07-revived-answered.png`; videos `desktop-light-07-move-then-revive.webm`, `phone-dark-07-move-then-revive.webm`. All four frames: `*-07-moved-look.png`, `*-07-moved-look-zoom.png`, `*-07-desk-new-conversation.png` |
| 08 | **An OpenCode revive that refuses and keeps the session (A18).** The conversation's entry was removed from OpenCode's store and Tend restarted. The conversation rests, and **Revive** refuses in OpenCode's words: *…OpenCode could not load its session (Internal error: OpenCode service failure); the conversation was not revived and its session is kept for the next try.* It stays resting with **Revive** offered again. | `*-08-opencode-resting.png`, `*-08-opencode-revive-refused.png`, `*-08-opencode-after-refusal.png`; video `desktop-light-08-opencode-revive-refused.webm` |
| 09 | **Workers on another program (AG-02).** Workers is set to `program: "claude-code"`. A new Worker lands on Claude Code (`✳` on its composer), and its launch guidance file carries Tend's pairing and a `# Workers` section with each skill. It answers after its first turn is stopped. | `desktop-light-09-new-worker-intake.png`, `desktop-light-09-worker-landed.png`, `*-09-workers-page.png`, `*-09-worker-conversation.png`, `*-09-worker-conversation-zoom.png`; video `desktop-light-09-worker-on-claude-code.webm` (the intake and the landing) |
| 10 | **The first-run check (LD-02) with a missing program,** in two parts. **pi off the PATH:** a provider is optional (C2), so there is no frame. Each pi conversation rests, its revive refuses with pi's install sentence, and the menu's pi row reads *Pi is not installed: "pi" is not on the launch PATH — install a current pi…*. **zellij off the PATH:** the first-run check puts *Missing program* on every context's frame before any spawn. The phone prints the sentence *zellij is not on PATH: install zellij 0.44.1 or newer (…)*; the desktop header shows the word and **Retry**. | `*-10-missing-pi-conversation.png`, `*-10-missing-pi-revive-refused.png`, `*-10-missing-pi-menu-row.png`, `*-10-missing-terminal-overview.png`, `*-10-missing-terminal-context.png` |
| 11 | **After the fixes (`8c9040a0`, `1eabace4`, `ae9b7392`): the three things the tour found on this branch, shot again.** The Claude Code conversations are on Claude desk, whose agent is `claudeCode({ model, effort: "high" })`. The branches are on Chats (pi). **Claude Code's effort is on the line:** the line reads `[✳] [model] [high]`. The effort is a fact of the launch, drawn in the press's place, with no picker behind it. `/effort` says *Effort is not picked here: it is a fact of the launch.* and opens nothing. **A Claude Code revive after a daemon restart reads model and effort from first paint:** Tend restarts, the page is reopened (CH-10, below), and the driver logs every distinct line from the moment the control first paints. In all four frames the only line is `[✳] [model] [high]`, from +0 ms. On the phone the first paint caught the conversation still *resting*, before the boot revive finished, and it already read the kept model and effort. The conversation then answers `You said: are you still Claude Code?`. **"Fork from here" opens the branch:** pressing it on the second message lands on `Fork tour N (fork)` itself, 333–879 ms after the press. The branch holds the first exchange only, has "second question" back in its composer, and runs on the same program (pi). | `*-11-claude-code-line.png`, `*-11-claude-code-line-zoom.png`, `*-11-claude-code-effort-slash.png`; `*-11-revive-before.png`, `*-11-revive-restarting.png`, `*-11-revive-first-paint.png`, `*-11-revived.png`, `*-11-revived-answered.png`, videos `*-11-revive.webm` (all four frames); `*-11-fork-offer.png`, `*-11-fork-opened.png`, videos `*-11-fork.webm` (all four frames) |

## What the tour found

1. **Fixed on this branch (`681273f6`).** The `tend/kit` view surface did not
   promise the program-mark exports that `213148bc` added to the kit
   (`PROGRAM_MARKS`, `ProgramFace`, `ProgramMark`, `programMarkOf`,
   `programNameOf`). This failed the ui shard. They are now promised; ui is
   1984 pass, 0 fail.
2. **A revived Claude Code conversation shows only its mark until its next
   turn** (`finding-desktop-light-claude-code-after-restart-no-model.png`, and
   `*-01-control-claude-code*.png` in every frame).
   - Claude Code names its model only in a turn's `system/init` frame, and the
     daemon does not carry the last known model across a revive.
   - After any Tend restart, the line reads `[✳]` until the next message; the
     `✳ → …` switch note in `phone-light-04-switch-note.png` lacks the model the
     same way.
   - Ruling 3 asks for model and effort from first paint. **Fixed on this
     branch (`8c9040a0`):** the model and effort the record last kept stand in
     on the glance from the moment the revived child does — on the record and
     on the snapshot — until the program names its own; the switch note reads
     them the same way. `1eabace4` and `ae9b7392` then made a kept label
     stand in only until the program describes itself, and put the launch's
     model on the line from the first describe. The frames above are from
     before the fix; **section 11** shows the revive after it, in every
     frame.
3. **Claude Code's effort is never on the line.** It is a launch fact
   (`claudeCode({ effort })`), and the transport does not wear it (`✳ Sonnet`,
   not `✳ Sonnet high`). **Fixed on this branch (`8c9040a0`):** the transport
   is launched with the effort and describes it from the first probe, as the
   reserved `effort` setting (a text value: on the line, no picker, a change
   still refused). A launch that names no effort shows nothing for it —
   the program's own default is not guessed at. `1eabace4` then drew a text
   effort as a fact in the press's place: before, it was a press that opened
   an empty picker. The frames above are from before the fix; **section 11**
   shows the line after it, in every frame.
4. **Pressing "Fork from here" does not open the branch.**
   - The branch is created (it appears in the list, with the draft carried), but
     the view stays on the original (`*-05-branch-after-press.png`).
   - `SessionSurface` asks the shell to open the new id before the snapshot holds
     it, and `sessionPlace` finds nothing. **Fixed on this branch (`8c9040a0`):**
     the shell keeps the wanted open and lands on the branch's own desk once
     the board holds it, on the phone and the desktop alike. `1eabace4` made
     it land whichever comes first, the answer or the snapshot. The frames
     above are from before the fix; **section 11** shows the press opening
     the branch, in every frame.
5. **Filed as tickets** on the backlog branch (`claude/backlog-prioritization-specs-up69e6`).
   Three are pre-existing on main. One (AG-04) is this branch's own wording.
   - **UX-19 (pre-existing on main): refusal toasts are one line and do not wrap.** The OpenCode and pi revive
     refusals run off both edges on the desktop, and on the phone most of the
     sentence is off screen (`*-08-opencode-revive-refused.png`,
     `phone-*-10-missing-pi-revive-refused.png`). The toast is unchanged by #307.
   - **AG-04 (this branch, not main): the OpenCode refusal opens with "This
     agent program does not speak the transport Tend requires"** before
     OpenCode's own words. That reads as the wrong cause for a session that is
     gone. Main `c81663e3` has no transport client and no OpenCode program, so
     this sentence exists only on #307's branch. The ticket waits for #307.
   - **CH-10 (pre-existing on main): after a daemon restart, an open
     conversation does not paint new replies until the page reloads.** The same happens on main `c81663e3`
     (`finding-main-c81663e3-no-reply-painted-after-restart.png` beside
     `finding-pr307-no-reply-painted-after-restart.png`). The move-then-revive
     videos and section 11's revive videos reload the page after the restart
     for this reason. On the phone, section 11's reopened page logged two
     `401` responses while it reconnected, then painted.
   - **UX-20 (pre-existing on main): on the phone, ⋯ → Move to… closes the
     sheet without listing contexts**
     (`phone-dark-07-move-verbs.png`, then `phone-dark-07-move-destinations.png`).
     The menu code is unchanged by #307. So the phone's move in the video is sent
     with the same `sessions.move` verb the desktop's menu sends.
   - **Not a ticket: the session header's crumb and the context page's rows print a model
     without its mark** (`Chats · local · Fake Pi`). This is open question 14 on
     the PR.

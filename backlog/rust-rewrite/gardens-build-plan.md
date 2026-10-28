# Gardens in Dioxus: build plan

Builds the "Tend Gardens" design (artifact `1ppeBKCkXeSbkXLE9qpdFK`, all 14
questions decided) on Dioxus 0.7.10 and `dioxus-primitives` at rev `9a758255`.
It starts from the Phase 1 POC (`dioxus/crates/tend-app`) and uses the current
daemon over its wire. It adds no daemon features. Where the design needs data
the daemon lacks, the gap is listed under "Data the daemon lacks".

## 1. Component map

**Primitive** means unstyled `dioxus-primitives`. **dx** means a styled component
copied in with `dx components add`. **Own** means our component.

| Design element | Built from | Why own, where own |
|---|---|---|
| **Map** (home board, islands, zoom levels, breadcrumb) | Own `Camera`: CSS-transform pan/zoom, wheel, pinch, double-click to enter, Esc to rise, one camera per board. Breadcrumb is own markup. | No pan/zoom primitive exists. Spike 6 measured this approach at 60 fps with the stream on. |
| Top bar (asks count, agents moving, clock) | dx `badge` and own row. The clock is injected. | |
| Stand-up and "Tendy stepped in" notes | Catalog `Prose` and `Note` inside dx `card` | Agent-drawn content |
| **Garden card** (island) | dx `card`, dx `badge` (state chip), a row of `Face`s with primitive `tooltip`, and dx `button` presses for "end met" (Confirm and close / Keep it open) and the suggested garden (Create it / Not now) | |
| New garden, end condition | Primitive `dialog` and dx `input`/`textarea`. Delete garden uses primitive `alert_dialog`. | |
| **Plan board grid** (tickets × steps) | Own `PlanGrid`: a CSS grid with `role="grid"`, a sticky ticket column, roving-tabindex arrow keys, and primitive `scroll_area` for overflow. Cells hold `Face` and a state word. Under 640 px, a container query switches the same `Grid` entry to one row per ticket, drawn as an own `StepTrack` of segments. | Primitives have only a 1-D `virtual_list`, and a plan board is tens of rows, so it needs no virtualisation. |
| **Agent card with scarf** | Own `Face` (sprite, scarf ring, state dot; §3) wrapped in primitive `tooltip`. The agent header uses dx `badge`, dx `button`s (Take over, Restart now, Open PR), primitive `progress` (context), and read-only `checkbox` for findings. On the phone, primitive `tabs` switch Chat and Board. | The face is art, not a control. |
| Agent board and conversation | The POC's SVG board and chat. The composer is a dx `textarea` that sends with `sessions.prompt`, the person's own turn and never mail, plus primitive `dropdown_menu` for the program and model menu. | The board and chat are already built. |
| Take over | dxterm `TerminalView` over `sessions.attach` | Spike 4. No primitive. |
| Desk (files, editor, reveal) | Primitive `collapsible` tree rows, CodeMirror kept as a web island (README), and a reveal chip in dx `badge` | No tree or editor primitive. |
| **Ask item** | Own `AskCard`: options as dx `button`s showing label, consequence and the lean mark, a `radio_group` per question when there are several, a `textarea` for the person's own words, and an own `TimeLeft` hairline (a port of the kit's CSS keyframe). It answers through `sessions.answerAsk` optimistically, and a refusal rolls it back with its reason beside the card. The asks list groups by `wait` (blocks / assumption), and the answered rows carry Undo. A new ask arrives through primitive `toast` with an Answer press. | Composition. Both apps use one ask shape. |
| **Tendy companion and chat tray** | Own `Tendy` launcher bottom-right (44 px target, sprite poses). The tray is an own non-modal panel driven by primitive `collapsible` and reuses the chat view. | The tray must leave the board usable, because Tendy draws on it. The dx `sheet` is a modal dialog. |
| ⌘K jump | Primitive `combobox` in a `dialog` | Spike 1 proved both in WebKit. |
| **Settings** (band and page) | The band is an own row of dx `badge`s along every board's foot. The page has a section nav (desktop: an own anchor list with scroll-spy; phone: grouped rows one tap deep). It uses dx `card` sections, primitive `select` (model per scarf, your hours), primitive `progress` (usage window), dx `button`s (Sign in again, Make it a base scarf, Keep it in Billing), and a `dialog` for "Pair another phone". The QR code is SVG from the `qrcode` crate. | |
| Refusals and rollbacks | Primitive `toast` | |
| **Phone asks queue** | Own `CardStack` of `AskCard`s, with pointer swipe and visible Previous/Next buttons, a "1 of 4" count, and "Read the whole ask". Bottom nav (Board · Asks) is primitive `tabs`, and Tendy keeps its corner. The board's pull-up asks sheet is dx `sheet`. | No swipe primitive exists. |

### Screens and states (checked against design v6)

v6 draws five screens on desktop and phone: Home, a garden, an agent, an ask,
and Settings. Each shows four states: **working, stalled, waiting on you,
done**. One view-model enum owns them, so no component picks a colour or a word
on its own:

```rust
enum WorkState { Working { verb }, Stalled { silent_for }, WaitingOnYou { ask, since }, Done { handed_to }, Waits { for_step }, Idle }
```

`Waits` ("waits for spec") and `Idle` ("·") are grid words, not one of the four
states. An ask that carries on with an assumption leaves its agent `Working`.

**The face carries two things.** The ring is the scarf (D2/D3), so state is
drawn as a 9 px dot at the face's top right plus a word beside it. The dot is
amber for waiting on you and red for stalled, and there is no dot for working or
done, which show as pose and word only. The dot has a 2 px card-coloured border.
The face's accessible name is "<callsign>, <scarf>, <word>", so colour is never
the only signal. **One check to add:** the amber dot sits next to the ochre
reviewer ring (slot 3), and the red dot next to the rose spec-writer ring
(slot 4). Add those two pairs to the kit's contrast test (`token-contrast.ts`)
before slice 2, so the dot stays distinct from its ring.

Each state resolves once to a **dot** (`none`, `you`, `stall`), a **pose** (§3)
and a **plain word**. Leaves receive the resolved value.

| | Working | Stalled | Waiting on you | Done |
|---|---|---|---|---|
| **Face** | Working pose, no dot | Quiet pose, red dot | Attentive pose, amber dot | Presenting once, no dot |
| **Plan grid cell** (desktop) | Face, verb, callsign ("reading quiet-heron") | Face, "silent 18 min · Tendy restarting" | "asked you 10:02" in amber | "done", "2 rounds" or "merged Mon", muted, no face |
| **Plan grid row** (phone) | One row per ticket: a track of step segments with the holder's face at the right, and "Build · fixing round 3 · PR #418" | Same, "silent 18 min · Tendy restarting" | "asked you · Spec" | "shipped" |
| **Garden card** | "on track", "2 of 6 shipped", spend, faces | "1 stalled" in red, Tendy's line under it | "2 asks" in amber | **End met**: "Confirm and close" and "Keep it open" presses |
| **Top bar and settings band** | "14 agents moving" | Not counted until Tendy hands it on | "4 asks" in amber | Shown in the stand-up |
| **Asks** (screen 4) | n/a | n/a | Grouped "it blocks" / "carrying on with an assumption". Options carry a consequence line and the agent's **lean**, plus "your own words". TimeLeft runs to `answerBy`. | "Answered today" (by Tendy or by you), with **Undo** while its bar runs |
| **Agent page** | Composer live, "last step 40s ago", Take over | Banner "No step for 18 minutes", **Take over** and **Restart now** | The ask inline above the composer | Read-only conversation, "Handed to review", the next holder named |
| **Phone agent** | Chat / Board tabs, Take over | Same banner | Same inline ask | Same read-only |

Other v6 elements now in the map: a suggested garden ("Create it" / "Not now"),
the Tendy tray (it wears no scarf at Home, D4), and the "new ask" notice with an
Answer press. On the phone, the asks open "1 of 4" with Previous/Next, and
"Read the whole ask" opens the full card. Settings has a section nav. Models are
chosen per scarf, and base-scarf promotion uses a card with "Make it a base
scarf" and "Keep it in Billing".

Attention travels up through one roll-up function (cell → garden → home). A WebKit
test covers each column: render a fixture in that state and check the dot, the
word and the accessible name at every level, at desktop and 390 px widths.

Every dx component is pinned in `Dioxus.toml` (`[components] registry = { git, rev = "9a758255…" }`).
We restyle each one on Tend's tokens and drop `dx-components-theme.css`. The copied
source is ours, like the kit's `.tend-ui`.

## 2. Design tokens: Tailwind v4 through dx

**Decision: Tailwind v4, compiled by dx's built-in Tailwind step**, from a
`tend-app/tailwind.css` that holds a verbatim copy of the kit's token layer.
- **Why.** The kit is Tailwind v4 already. Copying it keeps the same token names
  (`--color-ink`), utilities (`bg-surface`) and named voices (`type-stamp`), so
  a component reads the same in both apps and needs no translation table. Rust
  constants would split one palette into two languages. A hand-written CSS file
  would drop the utilities and the voices.
- **What is copied.** The `@theme` block, the `:root[data-appearance="dark"]`
  block, the `@utility` voices, the keyframes, and the Geist and Caveat font
  files. Each sits between `/* copied from packages/kit/src/design-system.css */`
  markers. The `@source` lines point at `src/**/*.rs`.
- **The drift test.** `cargo test -p tend-app tokens_match_kit` reads both sheets
  as text and compares the custom properties name by name (light and dark), the
  `@utility` bodies and the font hashes. It fails naming the first token that
  differs. Reading a file is not importing code, so the "no shared code" rule
  holds. The kit's contrast tests keep guarding the values, because the values
  are the same. To change a token, change the kit first, then re-copy.
- **Toolchain.** dx 0.7.10 downloads `tailwindcss` from GitHub by default, which
  breaks "Nix only". Add `tailwindcss_4` to the flake and set dx's `no_downloads`.
  Slice 0 confirms dx then uses the binary on `PATH`.
- **Appearance.** The `data-appearance` attribute is set on `<html>` from the
  system appearance, as the kit does today.

## 3. Sprites, animation and scarf colour

- **Atlas.** The bundle has five 1920×3072 atlases of about 5 MB each: canonical
  plus four scarf editions, four poses, 24 frames per pose. A pack step scales
  every frame uniformly, as the manifest's `rendering` rule allows, to 64×68 for
  faces and 128×136 for the launcher. The step is the existing `pack-sprites.py`
  with a scale flag; its output is committed under `tend-app/assets/` and loaded
  with `asset!()`.
- **Animation without re-renders.** A build step turns `manifest.json` into CSS
  keyframes that change `background-position` at each frame's exact millisecond
  offset (frame durations differ, so `steps()` cannot express them). Presenting
  runs once and holds frame 23. Under `prefers-reduced-motion`, a face shows the
  pose's `staticFrame`. A Rust test pins the generated CSS to the manifest's
  durations.
- **Scarf colour.** The scarf colour comes from the scarf's palette slot (D2)
  as `--scarf`. Gardens needs more scarves than the five baked editions, so the
  sprite is drawn twice: the body atlas, then a scarf-mask atlas tinted with
  `background-color: var(--scarf)` under `mask-image`. **The mask atlas does not
  exist yet.** Diffing the canonical and sage atlases picks up the scarf and also
  outline noise on the leaf and body, so the mask has to be drawn as a sixth
  edition (D3). Until it exists, a face is the canonical sprite with the design
  page's scarf ring. A garden-only scarf draws the ring dashed.
- **Pose from state.** `WorkState` (§1) maps to pose in the view model, never
  in the view: Working → Working, waiting on you → Attentive, done → Presenting
  once, otherwise Quiet. The state dot is a separate layer from the sprite, so
  it never needs art.

## 4. The catalog

There is one `enum View`, deserialised from a station's `draw` (already a
`serde_json::Value` on the snapshot) and rendered by one `match`. An unknown kind
renders a visible "can't show this" box and is logged; it never blanks the view.
The entries are generic, so no garden or ticket concept enters Tend's catalog:

`Stack`/`Row` (layout) · `Card` · `Heading` · `Prose` (HTML the daemon renders
with comrak) · `List` · `Chip { state }` · `Face { session, scarf_slot, state }` (the
renderer resolves `WorkState` to dot, pose and word, so a draw cannot pick its
own colour) ·
`Grid { columns, rows: [{ header, cells }] }` (the plan board) · `Ask { session,
ask }` (embeds the live ask) · `Note { by, at, text }` (stepped in, refused) ·
`Progress` · `Board { session, board }` · `Conversation { session }` ·
`Press { action }` (calls `actions.invoke`) · `TimeLeft { started_at, ms }`.

The map, settings band, breadcrumb, Tendy tray and asks queue are app chrome,
not catalog entries.

## 5. Gaps in dioxus-primitives

| Gap | Options | Plan |
|---|---|---|
| Zoomable canvas (pan, pinch, wheel, per-board camera) | (a) own CSS-transform camera (b) a canvas/WebGPU renderer | **a**. Spike 6 measured 60 fps. |
| 2-D grid with keyboard navigation | (a) own `role=grid` with roving tabindex (b) a table plus `virtual_list` rows | **a**. Add (b) if a garden passes ~200 tickets. |
| Free drag (move islands) | (a) none: code lays out plan boards and Tendy tidies the map (b) own drag on `move_interaction` (c) `drag_and_drop_list` (1-D reorder only) | **a** at launch (D6). |
| Swipe card stack (phone) | (a) own pointer swipe with buttons as the accessible path (b) buttons only | **a**. |
| Non-modal side tray | (a) own panel with `collapsible` (b) a modal `sheet` | **a**. |
| Time-left hairline | Port of the kit's CSS keyframe | Own. Small. |
| Sprite with tinted scarf | Own `Face` (§3) | Own. |
| Global ⌘K on desktop | (a) a document `keydown` handler (b) a native menu accelerator through Dioxus desktop | **b**, so it works with focus in any pane. |

## 6. Slices

Each slice starts with its failing test. Component tests run in Playwright WebKit
against the web build; render tests use `dioxus-ssr`. A daemon test is `--ignored`
and runs against the isolated daemon under `.cache/dioxus-poc/`.

**Wire types.** `tend-wire` is generated from both `packages/tend/src/catalogue.ts`
and the app procedures in `apps/daemon/src/transport/procedures.ts`, so every
procedure a slice calls is typed. Each has a TS-written fixture and a drift test.
The phase 1 generator covers only the catalogue, and widening it is part of
slice 0. The procedures each slice calls:

| Slice | Procedures |
|---|---|
| 0 | board stream, `sessions.transcript` (already), the `hello` build id |
| 3 | `stations.press` (stand-in garden presses) |
| 4 | `sessions.openAsks`, `sessions.answerAsk`, `sessions.askOpen`, `sessions.withdrawAsk` |
| 5 | `sessions.prompt`, `sessions.steer`, `sessions.abort`, `sessions.withdraw`, `sessions.recall`, `sessions.revive`, `sessions.rest`, `sessions.restart`, `sessions.rename`, `sessions.configure`, `sessions.archived`, `sessions.restore`, `sessions.delete`, `files.give` |
| 6 | `sessions.attach` |
| 7 | `sessions.desk`, `sessions.reveal` |
| 8 | `board.patch`, `board.comments.*` |
| 9 | `filters.read`, `filters.write`, `stations.actions` |
| 11 | `sessions.programs`, `stations.models`, `stations.health`, `memory.machines`, `agents.policy`, `agents.configure`, `accounts.list/add/remove`, `credentials.list/enter`, `stations.configure`, `memory.configure`, `host.reload/restart/sync`, `updates.status/install/switch` |
| 12 | `updates.*`, `host.release` |
| 14 | `gateway.status/relay/configure/rekey`, `devices.pair/revoke` |

0. **Tokens and shell wiring.** Add `tailwind.css` with the copied tokens, Nix
   `tailwindcss` and the fonts, then restyle the POC with utilities. Widen the
   wire generator. Wire the daemon-supervision crates into the app, and show a
   build-skew warning from the stream's `hello`.
   *Proof:* the drift test fails when one token changes. A WebKit test reads the
   computed `--color-ink` in both appearances. A skewed build id shows the
   warning.
1. **Catalog skeleton and states.** Add `View` with `Stack`, `Card`, `Heading`,
   `Prose`, `Chip` and `List`, an unknown-kind box, and `WorkState` with its
   roll-up.
   *Proof:* SSR render of JSON fixtures. An unknown kind renders the box. A table
   test covers each state → dot, word and pose, and the roll-up (one stalled
   cell makes the garden red and leaves the home count unchanged).
2. **Face.** Add the scaled atlas, the generated keyframes, reduced motion,
   the scarf ring in its D2 slot colour, and the state dot. The mask tint (D3)
   replaces the ring when the atlas lands. First, the kit's contrast test gains
   the dot/ring pairs.
   *Proof:* the keyframes test against the manifest. A WebKit test shows the
   static frame under reduced motion, the right pose and dot per state, the
   scarf colour from `--color-station-N-mark`, and the accessible name
   "<callsign>, <scarf>, <word>".
3. **Map.** Show stations as stand-in gardens (D8), islands with faces, the
   camera, enter and rise, the breadcrumb and per-board camera memory. A
   stand-in garden draws no colour of its own (D4). Its station's authored
   React region is not rendered: it shows the catalog draw if the station emits
   one, else the "can't show this" box.
   *Proof:* unit tests of the camera math and the zoom-level model. A WebKit test
   checks that double-click enters, Esc rises, returning restores the camera,
   and no island carries a station colour.
4. **Asks.** Add `AskCard`, `TimeLeft`, optimistic answering, the asks region
   on the map, and the top-bar count. Also: secret (masked) answers, "Read the
   whole ask" through `askOpen` (long fields, sign-in links), and a withdrawn ask
   or a gone asker shown as closed. A permission-gate ask shows its command. A
   new ask raises an in-app notice and a native notification.
   *Proof:* a wire fixture test per ask shape, then a daemon test: the seed
   example raises an ask, a click answers it, and the asking session receives
   the answer.
5. **Agent level.** Zoom into a face to reach the board, chat and composer. **The
   composer sends with `sessions.prompt`, the person's own turn, never
   `sessions.send`, which is mail.** The composer covers Stop and Continue (the
   stop rule, known-issues group 1), steer and queue, withdraw and recall, image
   and file attachments, drafts that survive a dropped connection, and the
   program and model menu. Chat rows cover tool output, thinking, compaction,
   subagent cards, "said" markers and mail rows. The header has Revive, Rest,
   Restart now and Rename. Downloads come through `files.give`. The Archive place
   under Home restores or deletes. A code Tendy (D5) uses the same `Face`
   sprite and has no chat tab: zooming in opens its log and its buttons.
   *Proof:* the POC self-check, extended: a typed message lands as the person's
   turn (a "said" marker by the person, not mail), and Stop leaves no turn
   running. A fixture code Tendy renders its log and buttons and no composer.
6. **Take over.** A terminal attach through `sessions.attach` into dxterm
   (spike 4: one write per frame), on desktop and on the phone.
   *Proof:* a daemon test types into a live session's terminal and reads the
   echo. WebKit at 390 px gets the same attach.
7. **Desk.** Files explorer, one open file, and reveal (`sessions.desk`,
   `sessions.reveal`), beside the board and chat. CodeMirror is kept as the
   editor, per the README.
   *Proof:* a daemon test where an agent's reveal opens the file once and the chip
   shows it again. An edit in the file shows on the next read.
8. **Board drawing.** Pen, shapes, arrows, text and eraser through `board.patch`.
   Comments: pins, threads, resolve and drafts. Sandboxed HTML pages. Mermaid as
   SVG rendered by the daemon (spike 5).
   *Proof:* a WebKit drawing round-trip into the daemon's board, and a comment
   thread resolved from the app.
9. **⌘K and keys.** Search gardens, agents and asks by name, run verbs and
   station actions, use filters saved per page, and the keyboard map (⌘B, ⌘W,
   ⌘E, ⌘,).
   *Proof:* WebKit filters by name, Enter navigates and the camera lands there,
   and a saved filter survives a restart.
10. **Plan board.** Add the `Grid`, `Face`, `Note` and `Press` entries, rendered
    from a fixture draw until a station draws one.
    *Proof:* SSR render of a fixture plan board. WebKit arrow keys move across
    cells, and the screen reader names the ticket, the step and its holder.
11. **Settings, read and edit.** The band, plus the page sections:
    - agent programs and fallback, policy and ladders;
    - models;
    - account sign-in and credentials;
    - per-station settings;
    - memory floor;
    - machines, with devbox presses (reconnect, sign-in, retry);
    - updates (install, switch);
    - the system / light / dark appearance preference.

    The usage-window bar reads each conversation's `usageLimit`. Edits are
    optimistic and roll back on refusal.
    *Proof:* a fixture test per section, and a daemon test per write: a ladder
    change, a credential entry, a station setting, a host reload.
12. **Updater and install handover.** Signing, staged swap, hold until idle,
    version floor and handover, ported from `native/tend-shell` onto Dioxus.
    *Proof:* an isolated install updates from build N to N+1 while holding for a
    running turn.
13. **Desktop shell.** Single instance, window state, close-to-hide, Dock
    reopen, external links and traffic lights.
    *Proof:* a second launch focuses the first. Window size survives a restart.
    **Usable desktop gardens app.**
14. **Phone layout.** Same crate. It opens on the asks `CardStack`, with bottom
    tabs, the board as a map, the pull-up sheet, and the native edit menu.
    *Proof:* WebKit at 390 px: one tap answers an ask, and every desktop place,
    Take over included, is reachable.
15. **Phone runtime.** `dx` iOS and Android builds, pairing over the relay (a
    Rust port of the Tauri pairing glue), deep links, the same-version rule, and
    a signed IPA and APK with every install.
    *Proof:* the Simulator answers an ask on an isolated daemon, a mismatched
    version is refused, and a VoiceOver pass by hand.

**Held for Brian's ruling, not in any slice:** budgets, one-off Workers
(Errands), the autonomy rail on plan boards, the Safety checker, the PRs store
port, the lead jobs, and every coverage-check "drop?" row.

## Data the daemon lacks

- **Gardens.** No create, goal, end condition, delete, per-garden scarves, or
  Home settings that new gardens start with. No Home garden with shared scarves. Until then,
  stations stand in.
- **Code Tendies.** Nothing runs rules as a Tendy with a sprite, a log,
  buttons and the four states; stations do that work today. No "one restart,
  then stop" per code Tendy.
- **Shared library.** No one library of tools and rules that gardens pick
  from; each station declares its own.
- **Plan board.** No tickets × steps, no one-agent-per-cell claim, no hand-off
  that starts the next step, no 15-minute stall rule. A station must draw a `Grid`.
- **Scarves.** A session has no role. The snapshot has no base or garden-only
  scarf, no rules on a scarf, no code-only flag, and nothing promotes one.
- **Home Tendy.** Tendy is not on `main`, so there is no stand-up and no
  "stepped in" notes. The tray binds to a chosen session until then.
- **Ask lean.** `AskOption` has `label` and `consequence`, but no field for the
  agent's recommended option. v6 marks one "lean".
- **Undo an answer.** No verb in the catalogue takes back an answer. v6 shows
  Undo while the answer's bar runs.
- **Garden end met, suggested gardens, base-scarf promotion.** None is on the
  wire (part of "Gardens" and "Scarves" above).
- **Ask deadline.** Asks have no answer-by time today; the design adds it. The
  wire ask has only `wait` (`waits` or `assumption`), so it needs an `answerBy`
  field. Expiry behaviour is D9.
- **Spend.** There is no spend per garden ("$9.10 today") and no cost so far
  per agent. Budgets are held for Brian.
- **Account-wide usage window.** Each conversation has `usageLimit`
  (`conversation-wire.ts:466`, utilisation), which slice 11 reads. There is no
  per-account read of the window or its reset time, and nothing shows "takes
  over at 95%". The fallback ladder moves on a spent limit, and nothing
  aggregates sessions by month.
- **Integration health.** Nothing in Tend reports the issue tracker, code host,
  chat, or a preview sign-in about to expire.
- **Scarf → model.** Nothing maps a scarf to a model. Today a station declares
  its `agent`.
- **Handed off / read-only.** A session that is not running is resting; it has
  no "handed to review" state.
- **Restart now.** `sessions.restart` restarts a turn. Confirm it serves a
  stalled agent.
- **Ticket store.** Close-match detection and "Tendy merged a duplicate" need
  tickets the plan board owns.
- **Machine reconnect history.** No read gives the reconnect count or the
  longest gap.
- **States.** Working, done and asked-you come from the snapshot (`status`,
  `question`, open asks). "Stalled" (15 minutes silent) and "waits for step"
  have no wire field. Until they do, the view model derives stalled from the last
  revision time, through an injected clock.
- **Your hours.** These live in station config (known-issues group 18), not in a
  Tend read. The design puts them in Settings.

## 7. Decisions (decided by Brian 2026-10-28)

**D1. Tokens.** The kit's Tailwind token layer is copied into the Dioxus app
and guarded by a drift test. The kit stays the one source.

**D2. Scarf colours.** Scarves use the kit's six station palette slots
(`--color-station-N-mark`), handed out like labels: spec 4, review 3, build 2,
fix 5, scout 1. They already pass contrast in both appearances.

**D3. Scarf mask atlas.** The sprite bundle's rule "context colour never
represents a role" is retired for scarves. A scarf-mask atlas is drawn as new
art and tinted at runtime, for any number of scarves. Until it exists, faces
use a ring under the canonical Tendy.

**D4. Garden colour.** A garden has no colour of its own. Colour is the
scarf's, and the Home Tendy wears no scarf in a garden.

**D5. The model (decided by Brian 2026-10-28, replaces the earlier D5).** A
garden is its tools, its rules, and the Tendies wearing its scarves; Home is
the top garden (README "The model"). A Tendy is an agent or code; a scarf is
tools plus rules, compiled into the daemon as Rust. Every rule has a wearer:
a garden's plan board is drawn as a generic `Grid` by rules its code Tendy
wears (such as the Lander). Tend keeps no ticket or step concept. Rules are
not fenced to a garden; an agent's cross-garden work goes through the Home
Tendy (Q7). One scarf per Tendy; Home holds every tool and a scarf combines
any of them. Settings are set once in Home and every new garden starts with
them. Code Tendies wear a grey scarf ring.

**D6. Dragging on the map.** None at launch. Code lays out plan boards, and
Tendy tidies the map.

**D7. Talking to Tendy.** Tend does no voice. OS dictation on the Mac and the
phone types into the composer.

**D8. Build order.** The desktop slices start now, with stations standing in for
gardens. The plan board swaps fixtures for real draws once the daemon draws
them. A stand-in garden draws no colour of its own, so a station's palette slot
never collides with the same slot worn as a scarf (D2, D4).

**D9. Ask answer-by time.** The time only informs. At expiry today's ask flow
is unchanged: the agent stays blocked, and the Home Tendy raises the ask once.
Nothing is auto-answered, withdrawn or re-asked. This needs the wire's
`answerBy` field and a once-per-ask raise (deduplicated on ask and reason,
known-issues group 20). Until the field exists, the card shows no bar.

# Gardens in Dioxus: build plan

Builds the "Tend Gardens" design (artifact `1ppeBKCkXeSbkXLE9qpdFK`, all 14
questions decided) on Dioxus 0.7.10 and `dioxus-primitives` at rev `9a758255`.
It starts from the Phase 1 POC (`dioxus/crates/tend-app`) and uses the current
daemon over its wire. It adds no daemon features. Where the design needs data
the daemon lacks, the gap is listed under "Data the daemon lacks".

**All UI is on a board** (D19, README "The model"). The app has one kind of
screen: a board, drawn from a template that places regions. Each region shows
one catalog `View` (§5). Home, a garden, an agent, a code Tendy and Settings are
five templates rendered by the same `Board` component. Every board is a fitted
grid of regions, including what agents draw; there is no pan/zoom canvas
anywhere. Templates are user config kept in the daemon, so they can be
customised. Home's template ships with Tend and is locked, but it is stored and
served like every other template, not its own component tree. No code path
branches on "is Home".

## 1. Architecture

### Module shape

| Crate · module | Owns | Interface |
|---|---|---|
| `tend-wire` | Wire types generated from the catalogue and the app procedures | Types and their serde |
| `tend-client` | The daemon connection, the board stream, procedure calls | `Client::call`, `Client::follow` |
| `tend-wire::template` | The template shape on the wire: which regions, their desktop area, their order when stacked, and whether the template is locked. Read with `templates.list`. | `Template`, `Region`, `Area`, `Source` |
| `tend-app::templates` | The templates the daemon serves, kept current from `templates.list`. Until the daemon serves them, it loads a fixture file with the five shipped templates in the same wire shape. | `Templates::for_subject(&Subject) -> &Template` |
| `tend-app::fill` | Turns a subject (what board is open), its template and the daemon's data into a filled board: one `View` per region. Holds every view-model rule (state roll-up, pose, word). Takes an injected clock. | `fill(subject, template, data, now) -> Filled` |
| `tend-app::board` | **The one renderer.** Lays regions out on a CSS grid on desktop and stacks them in one column under 640 px (container query, so the DOM is the same at both widths). An empty region takes no space. An unknown region kind draws the "can't show this" box. | `#[component] Board(board: Filled)` |
| `tend-app::catalog` | `enum View` and its one `match`. Every region is a catalog component. | `#[component] Show(view: View)` |
| `tend-app::nav` | The board path: open pushes, rise (Esc, or a breadcrumb step) pops. The breadcrumb draws the path. | `BoardPath`, `open`, `rise` |
| `tend-app::face` | Sprite, scarf ring and state dot (§4) | `#[component] Face(...)` |

The `board` module is deep: callers hand it a `Filled` and learn nothing about
grid areas, container queries, stacking order or empty regions. A template is
data only, owned by the daemon. `fill` is the one place that knows what a region's source
reads, so a new region kind is one `Source` arm in `fill` and, if it needs one,
one `View` arm in `catalog`. The POC's fixed three-column `Screen` is deleted
once slice 2 lands; its board and chat become the Agent template's regions.

### Type sketch

```rust
// tend-wire::template: owned data from the daemon (serde), no components.
#[derive(Deserialize, Serialize)] pub struct Template { pub id: TemplateId, pub name: String, pub locked: bool, pub regions: Vec<Region> }
#[derive(Deserialize, Serialize)] pub struct Region { pub id: String, pub source: Source, pub area: Area, pub stacked: u8 }
#[derive(Deserialize, Serialize)] pub struct Area { pub columns: (u8, u8), pub rows: (u8, u8) }
#[derive(Deserialize, Serialize)] pub enum Source {
    Standup, Gardens, CodeTendies, Asks(AskScope), Chat, SettingsBand,   // Home
    PlanGrid, Roster, Notes,                                              // Garden
    Header, Drawn(String), Desk,                                          // Agent (Chat, Asks too); Drawn names the region the agent fills
    State, Log, Buttons,                                                  // Code Tendy
    Section(SettingsSection),                                             // Settings
}
// procedure: templates.list -> Vec<Template>  (Home's arrives with locked: true)

// tend-app::templates and tend-app::fill
pub enum Subject { Home, Garden(StationId), Agent(SessionId), CodeTendy(StationId), Settings }
pub struct Templates { /* from templates.list, or the fixture until it exists */ }
impl Templates { pub fn for_subject(&self, subject: &Subject) -> &Template; }
pub struct Filled { pub template: Template, pub views: Vec<(String, View)> }
pub fn fill(subject: &Subject, template: &Template, data: &Data, now: Instant) -> Filled;

// tend-app::board and tend-app::nav
#[component] pub fn Board(board: Filled) -> Element;
pub struct BoardPath(Vec<Subject>);
```

`for_subject` looks the template up, not a branch on Home: Home's board goes
through `fill` and `Board` exactly as a garden's does. `locked` is the only thing
that marks Home's template, and only the daemon's write procedure reads it (the
app never edits a template at launch). `Subject` uses station ids while stations
stand in for gardens and code Tendies (D8).

### The five templates

| Template | Regions | Who places them |
|---|---|---|
| **Home** | Stand-up (with the clock), garden cards, Home's code Tendies card, asks (collected from every agent's board), settings band. Home's Tendy floats at the bottom right. | Shipped with Tend, locked |
| **Garden** | Plan grid, roster (faces by scarf), notes ("Tendy stepped in", refusals). No chat region: the garden's Tendy floats at the bottom right. | From the garden's scarves; no rearranging at launch |
| **Agent** | Header (state, presses, context), chat (the composer), the agent's asks, the drawn regions the agent fills (its card and boards), desk | The template places every region, the drawn ones included; the agent fills a drawn region by its id |
| **Code Tendy** | State, log, buttons. No chat. Used by Pantry, Tunnels, GitHub, the Safety gate and the Lander | Fixed |
| **Settings** | One region per section; part of Home's garden, opened from its foot | Fixed |

Only the **top bar** sits outside a board: the breadcrumb (the board path), the
asks count (pressing it opens Home's asks region), "N working" (agents in the
working state, rolled up across gardens), ⌘K, and the toasts. It is on every
board and the same everywhere.

Regions carry no header naming their component kind; a region shows only its
own content.

## 2. Component map

**Primitive** means unstyled `dioxus-primitives`. **dx** means a styled component
copied in with `dx components add`. **Own** means our component. Every row
below is a region kind (a catalog `View`) or part of one, except the top bar.

| Design element | Built from | Why own, where own |
|---|---|---|
| **Board renderer** (every screen) | Own `Board`: CSS grid areas from each region's `Area`, a container query under 640 px that stacks regions in `stacked` order, empty regions dropped. | No layout primitive fits; it is a few dozen lines of CSS generation. |
| Top bar (breadcrumb, asks count, N working) | dx `badge` and an own row. The breadcrumb is own markup over `BoardPath`. | |
| Stand-up and "Tendy stepped in" notes | Catalog `Prose` and `Note` inside dx `card` | Agent-drawn content |
| **Garden card** (Home region) | dx `card`, dx `badge` (state chip), a row of `Face`s with primitive `tooltip`, and dx `button` presses for "end met" (Confirm and close / Keep it open) and the suggested garden (Create it / Not now). Pressing the card opens the garden's board. | |
| **Home's code Tendies card** | dx `card` with one row per code Tendy: `Face` (grey ring), name, one line of state. A row opens that code Tendy's board. | |
| New garden, end condition | Primitive `dialog` and dx `input`/`textarea`. Delete garden uses primitive `alert_dialog`. | |
| **Plan grid** (Garden region) | Own `PlanGrid`: a CSS grid with `role="grid"`, a sticky ticket column, roving-tabindex arrow keys, and primitive `scroll_area` for overflow. Cells hold `Face` and a state word. In a container under 640 px the same `Grid` entry draws one row per ticket as an own `StepTrack` of segments. | Primitives have only a 1-D `virtual_list`, and a plan board is tens of rows, so it needs no virtualisation. |
| **Agent header** | Own `Face` (sprite, scarf ring, state dot; §4) wrapped in primitive `tooltip`, dx `badge`, dx `button`s (Revive, Open PR), primitive `progress` (context), and read-only `checkbox` for findings. | The face is art, not a control. |
| **Chat region** (Agent and Home) | The POC's chat. The composer is a dx `textarea` that sends with `sessions.prompt`, the person's own turn and never mail, plus primitive `dropdown_menu` for the program and model menu. Home's chat region is bound to the Home Tendy (a chosen session until Tendy is on `main`). | Built in the POC. |
| **Drawn regions** (Agent) | Each is a region in the board's grid, filled by the agent. A drawn board is the POC's SVG fitted to the region's width (its `viewBox` scales), scrolling inside the region when taller. No pan or zoom. The agent's card (`sessions.draw`) fills a drawn region too. | Fitting an SVG needs no primitive. |
| Desk region (files, editor, reveal) | Primitive `collapsible` tree rows, CodeMirror kept as a web island (README), and a reveal chip in dx `badge` | No tree or editor primitive. |
| **Ask card** (Agent region; collected by Home's asks region) | Own `AskCard`: options as dx `button`s showing label, consequence and the lean mark, a `radio_group` per question when there are several, a `textarea` for the person's own words, and an own `TimeLeft` hairline (a port of the kit's CSS keyframe). It answers through `sessions.answerAsk` optimistically, and a refusal rolls it back with its reason beside the card. Home's asks region groups by `wait` (blocks / assumption), and answered rows carry Undo. In a container under 640 px the asks region shows one card at a time: pointer swipe plus visible Previous/Next buttons, "1 of 4", and "Read the whole ask". A new ask raises a primitive `toast` with an Answer press that opens the asking agent's board. | Composition. One ask shape everywhere. No swipe primitive exists. |
| **Code Tendy regions** | State: `Face` and the state word. Log: catalog `List` of rows. Buttons: catalog `Press` entries as dx `button`s. | |
| ⌘K jump | Primitive `combobox` in a `dialog`; Enter opens the board | Spike 1 proved both in WebKit. |
| **Settings band** (Home region) | An own row of dx `badge`s; pressing one opens the Settings board at that section. | |
| **Settings sections** (Settings regions) | dx `card` per section, primitive `select` (model per scarf, your hours), primitive `progress` (usage window), dx `button`s (Sign in again, Make it a base scarf, Keep it in Billing), and a `dialog` for "Pair another phone". The QR code is SVG from the `qrcode` crate. On desktop a section list of anchors with scroll-spy is one more region; stacked, it is the first region. | |
| Refusals and rollbacks | Primitive `toast` | |

### Templates and states (checked against design v6)

v6 draws five screens on desktop and phone: Home, a garden, an agent, an ask,
and Settings. Under D19 these are four templates plus the ask card, which is a
region on the asking agent's board and in Home's asks region; the code Tendy
template is new. Each shows four states: **working, stalled, waiting on you,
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
before slice 3, so the dot stays distinct from its ring.

Each state resolves once, in `fill`, to a **dot** (`none`, `you`, `stall`), a
**pose** (§4) and a **plain word**. Regions receive the resolved value.

| Template · region | Working | Stalled | Waiting on you | Done |
|---|---|---|---|---|
| **Face** (every template) | Working pose, no dot | Quiet pose, red dot | Attentive pose, amber dot | Presenting once, no dot |
| **Top bar** | "14 working" | Not counted until Tendy hands it on | "4 asks" in amber | Shown in the stand-up |
| **Home · garden card** | "on track", "2 of 6 shipped", faces | "1 stalled" in red, Tendy's line under it | "2 asks" in amber | **End met**: "Confirm and close" and "Keep it open" presses |
| **Home · code Tendies card** | One line of state ("3 databases") | The row's word in red ("disk low", "devbox unreachable") | The row also comes up in the asks region | n/a |
| **Home · asks** | n/a | n/a | Grouped "it blocks" / "carrying on with an assumption". Options carry a consequence line and the agent's **lean**, plus "your own words". TimeLeft runs to `answerBy`. Stacked: "1 of 4" with Previous/Next. | "Answered today" (by Tendy or by you), with **Undo** while its bar runs |
| **Garden · plan grid cell** (desktop) | Face, verb, callsign ("reading quiet-heron") | Face, "silent 18 min · Tendy restarting" | "asked you 10:02" in amber | "done", "2 rounds" or "merged Mon", muted, no face |
| **Garden · plan grid row** (stacked) | One row per ticket: a track of step segments with the holder's face at the right, and "Build · fixing round 3 · PR #418" | Same, "silent 18 min · Tendy restarting" | "asked you · Spec" | "shipped" |
| **Agent · header and chat** | Composer live, "last step 40s ago" | The word in red in State, composer live | The ask card region above the chat | Read-only conversation, "Handed to review", the next holder named |
| **Code Tendy · state, log, buttons** | Face and word, log runs, buttons live | Red dot and word; after its one restart, "stopped". A stopped Safety gate also shows in the top bar as a Tend-wide outage. | A card in its asks, also collected by Home | n/a |

Other v6 elements in the map: a suggested garden ("Create it" / "Not now") on
Home's garden cards, the Home Tendy's chat region (the Tendy wears no scarf at
Home, D4), and the "new ask" notice with an Answer press. Settings has a section
list. Models are chosen per scarf, and base-scarf promotion uses a card with
"Make it a base scarf" and "Keep it in Billing". On the phone every template is
the same board stacked; there is no separate asks screen or bottom tabs.

Attention travels up through one roll-up function in `fill` (cell → garden →
Home). A WebKit test covers each column: render a fixture in that state and
check the dot, the word and the accessible name at every level, at desktop and
390 px widths.

Every dx component is pinned in `Dioxus.toml` (`[components] registry = { git, rev = "9a758255…" }`).
We restyle each one on Tend's tokens and drop `dx-components-theme.css`. The copied
source is ours, like the kit's `.tend-ui`.

## 3. Design tokens: Tailwind v4 through `build.rs`

**Decision: Tailwind v4, compiled by `tend-app/build.rs` with the `tailwindcss`
`mise.toml` pins**, from a `tend-app/tailwind.css` that holds a verbatim copy of
the kit's token layer. A plain `cargo build` never runs dx, so dx's Tailwind step
could not be the one the app depends on. *Claude's call (2026-11-02), for Brian to
overrule; it replaces "through dx".*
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
- **Toolchain.** `build.rs` runs the `tailwindcss` on `PATH`, so every build goes
  through `mise exec` and fails naming `mise.toml` without it. It also puts the
  fonts and the face's atlas inside the sheet as data, and `src/sheet.rs` holds the
  result: each window's head links it, and the web build inlines it. **dx beside
  `build.rs`:** `dx build --platform desktop --features desktop` still
  builds and its bundle draws sheet, fonts and sprite (checked 2026-11-02). dx sees
  `tailwind.css` and also runs its own Tailwind step, which writes an unused
  `assets/tailwind.css` (git-ignored); nothing links that file.
- **Appearance.** The `data-appearance` attribute is set on `<html>` from the
  system appearance, as the kit does today.

## 4. Sprites, animation and scarf colour

- **Atlas.** The bundle has five 1920×3072 atlases of about 5 MB each: canonical
  plus four scarf editions, four poses, 24 frames per pose. A pack step scales
  every frame uniformly, as the manifest's `rendering` rule allows, to 64×68 for
  faces and 128×136 for the larger face in the chat region. The step is the
  existing `pack-sprites.py` with a scale flag; its output is committed under
  `tend-app/assets/`. It loads as data inside the compiled sheet (§3), never through
  `asset!()`, whose desktop route looks only inside a bundle, so a binary run by
  hand showed empty rings. *Claude's call (2026-11-02), for Brian to overrule.* Built
  so far: one canonical atlas at 60×64 a frame, about 470 KB, 620 KB in the sheet;
  the scale step and the larger face are not built. If more atlases come (the
  design page's, §2 of the drift list), each adds its size to the one sheet every
  window links: serve them from the same `tend-sheet://` scheme at that point.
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
- **Pose from state.** `WorkState` (§2) maps to pose in `fill`, never in the
  view: Working → Working, waiting on you → Attentive, done → Presenting once,
  otherwise Quiet. The state dot is a separate layer from the sprite, so it never
  needs art.

## 5. The catalog

There is one `enum View`, deserialised from a station's `draw` or an agent's
`sessions.draw` (already a `serde_json::Value` on the snapshot), or built by
`fill` for the regions Tend draws itself. It is rendered by one `match`, so a
region is a catalog component whoever filled it. An unknown kind renders a
visible "can't show this" box and is logged; it never blanks the board. The
entries are generic, so no garden or ticket concept enters Tend's catalog:

`Stack`/`Row` (layout) · `Card` · `Heading` · `Prose` (markdown the app renders
with comrak) · `List` · `Chip { state }` · `Face { session }` (the renderer
reads the agent's state, scarf and callsign from the data it holds and resolves
`WorkState` to dot, pose and word, so a draw cannot pick its own state or colour) ·
`Grid { columns: [{ label, beside }], rows: [{ header, beside, cells, press,
menu }] }` (the plan grid: beside a column's label its drawer puts what it
likes, a switch or a name; beside a row's header, its chips, tags and author,
each dropped whole before the header truncates; the row's press and its ⋯
menu) · `Ask { from,
ask }` (embeds the live ask; `from` is the session or code Tendy that asks) · `Note { by, at, text }` (stepped in, refused) ·
`Progress` · `Board { session, board }` (a drawn board fitted to its region) ·
`Conversation { session }` (chat and composer) · `Desk { session }` · `Setting { id, path, label, value, control }` (a
select, toggle, text, secret or JSON field, the last for a number, a list or an
object, on the whole setting or on the place inside it `path` names, such as one
column's Auto in a setting kept per column; one write procedure per id, where
null clears the choice, and a value its field cannot write or a place the
setting does not hold is refused) ·
`Press { action }` (calls `actions.invoke`) · `TimeLeft { started_at, ms }` ·
`Opens { subject }` (a press that opens another board).

The top bar (breadcrumb, counts, ⌘K, toasts) is the only app chrome. The map,
the settings band, the Tendy tray and the asks queue are no longer chrome: the
map and its pan/zoom camera are gone, and the rest are regions.

## 6. Gaps in dioxus-primitives

| Gap | Options | Plan |
|---|---|---|
| Region layout that stacks on the phone | (a) own: CSS grid areas plus a container query and `order` (b) a Rust branch on window width | **a**. One DOM at every width, so WebKit tests both by resizing. |
| 2-D grid with keyboard navigation | (a) own `role=grid` with roving tabindex (b) a table plus `virtual_list` rows | **a**. Add (b) if a garden passes ~200 tickets. |
| Free drag (move regions or cards) | (a) none: templates place regions and code lays out plan grids (b) own drag on `move_interaction` (c) `drag_and_drop_list` (1-D reorder only) | **a** at launch (D6). |
| Swipe through the asks region when stacked | (a) own pointer swipe with buttons as the accessible path (b) buttons only | **a**. |
| Time-left hairline | Port of the kit's CSS keyframe | Own. Small. |
| Sprite with tinted scarf | Own `Face` (§4) | Own. |
| Global ⌘K on desktop | (a) a document `keydown` handler (b) a native menu accelerator through Dioxus desktop | **b**, so it works with focus in any region. |

## 7. Slices

> [`modules.md`](modules.md) now owns build order and parallelism. Its "App
> slices 0–16 mapped to modules" table says which modules build each slice
> below. Slice 10 is built as port-rebuild's Rebuild 1 says (pages and
> comments), not with the drawing tools named here.

Each slice starts with its failing test. Component tests run in Playwright WebKit
against the web build; render tests use `dioxus-ssr`. A daemon test is `--ignored`
and runs against the isolated daemon under `.cache/dioxus-poc/`. From slice 2 on,
every WebKit proof runs at desktop width and at 390 px, because the phone is the
same board stacked; no slice adds a phone screen.

The board renderer lands early (slice 2). Each later slice adds a template or
region kinds to it, never a screen.

**Wire types.** `tend-wire` is generated from both `packages/tend/src/catalogue.ts`
and the app procedures in `apps/daemon/src/transport/procedures.ts`, so every
procedure a slice calls is typed. Each has a TS-written fixture and a drift test.
The phase 1 generator covers only the catalogue, and widening it is part of
slice 0. The procedures each slice calls:

| Slice | Procedures |
|---|---|
| 0 | board stream, `sessions.transcript` (already), the `hello` build id |
| 2 | `templates.list` (once the daemon has it; the fixture file until then) |
| 4 | `stations.press` (stand-in garden presses) |
| 5 | `sessions.openAsks`, `sessions.answerAsk`, `sessions.askOpen`, `sessions.withdrawAsk` |
| 6 | `sessions.prompt`, `sessions.steer`, `sessions.abort`, `sessions.withdraw`, `sessions.recall`, `sessions.revive`, `sessions.rest`, `sessions.restart`, `sessions.rename`, `sessions.configure`, `files.give` |
| 7 | `stations.actions`, `stations.press` (stand-in code Tendies' buttons) |
| 9 | `sessions.desk`, `sessions.reveal` |
| 10 | `board.patch`, `board.comments.*` |
| 11 | `filters.read`, `filters.write`, `stations.actions` |
| 13 | `sessions.programs`, `stations.models`, `stations.health`, `memory.machines`, `agents.policy`, `agents.configure`, `accounts.list/add/remove`, `credentials.list/enter`, `stations.configure`, `memory.configure`, `host.reload/restart/sync`, `updates.status/install/switch`, `sessions.archived`, `sessions.restore`, `sessions.delete` |
| 14 | `updates.*`, `host.release` |
| 16 | `gateway.status/relay/configure/rekey`, `devices.pair/revoke` |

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
   cell makes the garden red and leaves the Home count unchanged).
2. **Board renderer, templates and the board path.** Add the wire `Template`,
   `Region` and `Source` types, `Templates`, `fill`, the `Board` renderer and
   `BoardPath` with the top bar's breadcrumb. Open pushes onto the path; Esc and
   the breadcrumb rise. The POC's board and chat become the Agent template's
   drawn and chat regions, and the POC's `Screen` is deleted. The five shipped
   templates are a fixture file in the wire shape (Home with `locked: true`),
   which `Templates` loads until the daemon serves `templates.list`; then the
   fixture becomes the test of that procedure. Region contents come from
   fixtures where the daemon has no read.
   *Proof:* the template fixture round-trips through the wire types. SSR renders
   a fixture template and each region lands in its grid area. WebKit at 1280 px
   and 390 px: the same DOM, regions placed on desktop and stacked in `stacked`
   order on the phone, an empty region takes no space, an unknown region kind
   draws the box, and no region shows a component-kind header. Home, Agent and
   a test-only template all render through `Board` (the app has one route
   component). Editing the fixture's Agent template moves its regions with no
   code change. Opening and rising update the breadcrumb.
3. **Face.** Add the scaled atlas, the generated keyframes, reduced motion,
   the scarf ring in its D2 slot colour, and the state dot. The mask tint (D3)
   replaces the ring when the atlas lands. First, the kit's contrast test gains
   the dot/ring pairs.
   *Proof:* the keyframes test against the manifest. A WebKit test shows the
   static frame under reduced motion, the right pose and dot per state, the
   scarf colour from `--color-station-N-mark`, and the accessible name
   "<callsign>, <scarf>, <word>".
4. **Home and Garden templates, first cut.** Home's garden cards region with
   stations as stand-in gardens (D8), the code Tendies card, the stand-up and
   the top bar's "N working" (agents in the working state, rolled up across
   gardens). A garden card opens the Garden template with its roster (faces by
   scarf) and notes, and no Tendy chat region; the plan grid region draws the "can't show this"
   box until slice 12. A stand-in garden draws no colour of its own (D4). Its
   station's authored React region is not rendered: it shows the catalog draw
   if the station emits one, else the box.
   *Proof:* WebKit opens Home, presses a garden card, lands on its board with
   "Home › <garden>" in the breadcrumb, and Esc returns to Home. No card carries
   a station colour. At 390 px the same regions stack.
5. **Asks.** Add `AskCard` and `TimeLeft` as the Agent template's asks region,
   Home's asks region collecting every open ask, optimistic answering, and the
   top bar's asks count, which opens Home's asks region. Also: secret (masked) answers, "Read the whole ask" through
   `askOpen` (long fields, sign-in links), and a withdrawn ask or a gone asker
   shown as closed. A permission-gate ask shows its command. A new ask raises an
   in-app notice and a native notification; Answer opens the asking agent's
   board. Stacked, Home's asks region shows one card at a time with
   Previous/Next and swipe.
   *Proof:* a wire fixture test per ask shape, then a daemon test: the seed
   example raises an ask, a click in Home's asks region answers it, the same
   card closes on the agent's board, and the asking session receives the
   answer. WebKit at 390 px answers with one tap.
6. **Chat region and the Agent header.** The chat region with its composer on
   the Agent template, and Home's Tendy chat region bound to a chosen session
   until Tendy is on `main`. **The composer sends with `sessions.prompt`, the
   person's own turn, never `sessions.send`, which is mail.** The composer
   covers Stop and Continue (the stop rule, known-issues group 1), steer and
   queue, withdraw and recall, image and file attachments, drafts that survive a
   dropped connection, and the program and model menu. Chat rows cover tool
   output, thinking, compaction, subagent cards, "said" markers and mail rows.
   The header region has Revive, Rest, Restart now and Rename. Downloads come
   through `files.give`.
   *Proof:* the POC self-check, extended: a typed message lands as the person's
   turn (a "said" marker by the person, not mail), and Stop leaves no turn
   running. The same check passes in Home's chat region.
7. **Code Tendy template.** State, log and buttons regions, no chat. Home's code
   Tendies card opens it. Pantry and the Safety gate stand in as stations (D8);
   their buttons are station actions. A Safety gate outage shows in the top bar.
   *Proof:* a fixture code Tendy renders its state, log and buttons and no
   composer. A daemon test presses a stand-in Pantry button from its board.
8. **Take over: dropped** (Brian, 2026-11-03). Opening an agent shows its chat,
   and typing there is a plain message in any state. No Shell either (Brian,
   2026-11-03: "no"), so there is no terminal view and no attach.
9. **Desk region.** Files explorer, one open file, and reveal (`sessions.desk`,
   `sessions.reveal`) as a region on the Agent template. CodeMirror is kept as
   the editor, per the README.
   *Proof:* a daemon test where an agent's reveal opens the file once and the chip
   shows it again. An edit in the file shows on the next read.
10. **Drawn regions and drawing.** Each drawn region is a grid region the agent
    fills: a drawn board is fitted to the region's width and scrolls inside it
    when taller, with no pan or zoom. Pen, shapes, arrows, text and eraser
    through `board.patch`. Comments: pins, threads, resolve and drafts. Sandboxed
    HTML pages. Mermaid as SVG rendered by the daemon (spike 5). The agent's
    card (`sessions.draw`) fills a drawn region too.
    *Proof:* WebKit: a drawn board fills its region's width at 1280 px and at
    390 px with no pan or zoom control, a drawing round-trips into the daemon's
    board, and a comment thread resolves from the app.
11. **⌘K and keys.** Search gardens, agents, code Tendies and asks by name; Enter
    opens that board. Run verbs and station actions, use filters saved per
    board, and the keyboard map (⌘B, ⌘W, ⌘E, ⌘,; ⌘, opens Settings).
    *Proof:* WebKit filters by name, Enter opens the board and the breadcrumb
    shows its path, and a saved filter survives a restart.
12. **Plan grid region.** Add the `Grid`, `Note` and `Press` entries to the
    Garden template's plan grid region, rendered from a fixture draw until a
    station draws one.
    *Proof:* SSR render of a fixture plan grid. WebKit arrow keys move across
    cells, the screen reader names the ticket, the step and its holder, and at
    390 px the same draw shows one `StepTrack` row per ticket.
13. **Settings template.** Home's settings band, and the Settings board it opens,
    with one region per section:
    - agent programs and fallback, policy and ladders;
    - models;
    - account sign-in and credentials;
    - per-station settings;
    - memory floor;
    - machines, with devbox presses (reconnect, sign-in, retry);
    - updates (install, switch);
    - archived agents (restore or delete);
    - the system / light / dark appearance preference.

    The usage-window bar reads each conversation's `usageLimit`. Edits are
    optimistic and roll back on refusal.
    *Proof:* a fixture test per section region, and a daemon test per write: a
    ladder change, a credential entry, a station setting, a host reload. A band
    press opens Settings at that section.
14. **Updater and install handover.** Signing, staged swap, hold until idle,
    version floor and handover, ported from `native/tend-shell` onto Dioxus.
    *Proof:* an isolated install updates from build N to N+1 while holding for a
    running turn.
15. **Desktop shell.** Single instance, window state, close-to-hide, Dock
    reopen, external links and traffic lights.
    *Proof:* a second launch focuses the first. Window size survives a restart.
    **Usable desktop gardens app.**
16. **Phone runtime.** `dx` iOS and Android builds, pairing over the relay (a
    Rust port of the Tauri pairing glue), deep links that open a board path, the
    native edit menu, the same-version rule, and a signed IPA and APK with every
    install. It opens on Home, stacked.
    *Proof:* the Simulator answers an ask in Home's asks region on an isolated
    daemon, every template is reachable, a mismatched version is
    refused, and a VoiceOver pass by hand.

**Held for Brian's ruling, not in any slice:** budgets, one-off Workers
(Errands), the autonomy rail on plan grids, the Safety checker, the PRs store
port, the lead jobs, and every coverage-check "drop?" row.

## Data the daemon lacks

- **Templates.** Templates are user config, so the daemon owns them (D19). It
  has no template storage, no `templates.list` read, no write procedure to
  customise one, and no `locked` flag that makes the write refuse Home's
  template. Home's template ships with Tend and is stored and served like the
  others. Until the read exists, the app loads the five shipped templates from a
  fixture file in the wire shape (slice 2). Once gardens carry their own
  scarves, the daemon must also say which scarves a garden has so `fill` can
  build its roster.
- **Region data.** Every region names the read that fills it in `fill`. Regions
  with no read today render from fixtures: the stand-up, "stepped in" notes, the
  code Tendies' state lines and logs, and a garden's notes.
- **More than one drawn region per session.** The agent fills drawn regions of
  its board's template by region id. Today `sessions.draw` gives a session one
  card, and its boards come through `board.patch`. The daemon needs a session to
  draw into several regions, each named by its region id. Until then, the card
  fills the first drawn region and each open board fills the next.
- **Board identity for gardens and code Tendies.** A board opens by subject.
  Sessions and stations have ids; gardens and code Tendies have none, so
  stations stand in (D8).
- **Gardens.** No create, goal, end condition, delete, per-garden scarves, or
  Home settings that new gardens start with. No Home garden. Until then,
  stations stand in.
- **Code Tendies.** Nothing runs rules as a Tendy with a sprite, a log,
  buttons and the four states; stations do that work today. No "one restart,
  then stop" per code Tendy. No common log read; each station draws its own page.
- **Shared library.** No one library of tools and rules that gardens pick
  from; each station declares its own.
- **Plan board.** No tickets × steps, no one-agent-per-cell claim, no hand-off
  that starts the next step, no 15-minute stall rule. A station must draw a `Grid`.
- **Scarves.** A session has no role. The snapshot has no base or garden-only
  scarf, no rules on a scarf, no code-only flag, and nothing promotes one.
- **Home Tendy.** Tendy is not on `main`, so there is no stand-up and no
  "stepped in" notes. Home's chat region binds to a chosen session until then.
- **Ask lean.** `AskOption` has `label` and `consequence`, but no field for the
  agent's recommended option. v6 marks one "lean".
- **Undo an answer.** No verb in the catalogue takes back an answer. v6 shows
  Undo while the answer's bar runs.
- **Garden end met, suggested gardens, base-scarf promotion.** None is on the
  wire (part of "Gardens" and "Scarves" above).
- **Ask deadline.** Asks have no answer-by time today; the design adds it. The
  wire ask has only `wait` (`waits` or `assumption`), so it needs an `answerBy`
  field. Expiry behaviour is D9.
- **Spend.** Tend tracks no spend, so the garden card shows no cost (Brian
  2026-10-28). Budgets are held for Brian.
- **Account-wide usage window.** Each conversation has `usageLimit`
  (`conversation-wire.ts:466`, utilisation), which slice 13 reads. There is no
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
  have no wire field. Until they do, `fill` derives stalled from the last
  revision time, through an injected clock.
- **Your hours.** These live in station config (known-issues group 18), not in a
  Tend read. The design puts them in Settings.

## Rulings of 2026-11-02 (these override anything below that disagrees)

The screens follow the Tend Gardens design (`design/gardens.html`), not the TS
screens. TS is a source only for what `port-rebuild.md` marks Port, for known
issues, and for behaviour with no design; its screens and layouts are never a
reference. The kit's tokens stay (D1).

- **Tabs, splits, windows:** kept, styled quietly, and panes can be dragged. D6
  still holds inside a board: a board's regions are a fitted grid and are not
  dragged.
- **New agent:** leaves the top bar and moves into the Errands garden.
- **Appearance, Updates, Storage:** one small "This Mac" region in Settings.
- **`tend call`, `tend action`, `tend diagnose`:** not ported (D8 wins over the
  `fix-cli` row).
- **Settling a check:** limited to a scarf that picks the verdict tool on the
  direct `Cx::verdict` call too, not only on the tool route.
- **Machine reload, restart, sync:** mean what they mean in TS.
- **`Rule` and the store:** the store stays untyped and `Rule` keeps the shape
  built, unless Brian writes it himself later.
- **Grants:** mint, revoke and calls are not built. A session's tools come from its scarf and its reach
  from owner state; a real need gets a tool on a scarf.
- **Colours:** colours identify gardens and scarves; how they are handed out does not matter. This retires
  D4: a garden has a colour of its own.
- **Tendy sizes:** no fixed meanings in code; the story's "smaller, because it was only just planted" is its reason, not a rule. The Home Tendy is the largest, particular Tendies are smaller, and the
  smallest can sit on things like Settings.
- **Free-written views and their lock:** dropped.
- **Leaf Tray:** its place goes to the floating Tendy (Brian, 2026-11-03). The current garden's Tendy
  floats at the bottom right on every view, and a click opens its chat. It is not shown where that
  Tendy's chat is already on screen (an agent's own garden). A garden with no Tendy of its own shows Home's.
- **Sprites:** one base sprite, and every colour is a recolour of it by one script. No rings.
- **Behaviour stays as coded during the screen round:** where the design and the code disagree on behaviour, the
  code wins for now. Pantry raises no ask of its own; its row turns amber. A stalled agent shows the word in red in its State region and nothing else special: no banner, no filled press, and its composer stays live. There is no Take over (Brian, 2026-11-03: "I don't think there should be a take over flow at all. There are just agents like on TS, and you can open all of then and get a chat interface to see what's going on or type. Typing is taking over but is not a particular flow, is just another message."). Terminal is paper and ink.
- **Vocabulary:** a Tendy's scarf changes; nothing "moves". The word Move leaves the app.
- **The model:** README "Gardens all the way down" overrides this plan's boards, D4, D5's Garden wording and
  garden-only scarves until they are rewritten. The screens stay as the design draws them.
- **Scarf picks:** a garden inherits no scarf, from Home or its parent. Outside Home a Tendy wears only what
  its garden picks itself. Older docs saying "Home shared scarf" mean a scarf a garden picks.
- **Upkeep:** an ordinary garden, and its keeper reaches every machine. No keeper
  role in core.
- **One-press ask answer, any agent closes a stale ask, merge rules:** follow TS.
- **Automations:** off until the TS version is deprecated, behind one visible
  Home switch.
- **Theo:** the Rust build is never pointed at any Theo repo, PR, ticket or Slack.

## 8. Decisions (decided by Brian 2026-10-28)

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

**D6. Fitted grids, no dragging.** Every board is a fitted grid of regions
placed by its template, which is user config (D19). Nothing is dragged.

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

**D19. All UI is on a board (numbered as on the design page) (decided by Brian 2026-10-28).** There is one kind
of screen: a board drawn from a template that places regions, each region a
catalog component. Home's template is the most powerful and is fixed, but it is
a template, not a special case; no code path branches on "is Home". The
templates are Home (stand-up, garden cards, Home's code Tendies card, asks,
settings band), Garden (plan grid, roster, notes; from the garden's
scarves; no rearranging at launch), Agent (chat plus the regions the agent
draws), Code Tendy (log, buttons and state; no chat; Pantry, Tunnels, GitHub,
the Safety gate, the Lander) and Settings (fixed, part of Home's garden; its
sections are regions). Asks are card regions on the asking agent's board, and
Home's asks region collects them; there is no asks screen. The current
garden's Tendy floats at the bottom right on every view, and a click opens its
chat (Brian, 2026-11-03). It is not shown where that Tendy's chat is already on
screen (an agent's own garden). A garden with no Tendy of its own shows Home's.
README "Every view is a garden" says this in garden words: an agent's view is
its own garden, and Settings is part of Home's garden. The phone
renders the same boards with regions stacked in one column. Navigation opens
boards, and the breadcrumb is the board path.

Follow-up rulings (Brian 2026-10-28): every board is a fitted grid of regions,
including what agents draw; there is no pan/zoom canvas anywhere. Templates are
user config kept in the daemon so they can be customised; Home's ships with Tend
and is locked, but is stored and served like the others. An agent fills regions
of its board's template. The top bar is on every board and the same everywhere:
the asks count opens Home's asks region, and "N working" counts agents in the
working state across gardens. Regions carry no component-kind header. The garden
card shows no cost; Tend tracks no spend.

Template rulings (Brian 2026-10-28): an agent only fills the regions its
template declares; a draw with no free region is refused, naming the regions it
may use. Brian and any agent given the tool edit templates through the same
write procedure (no editor screen, ever: Brian, 2026-11-04, "There will never be a screen."); Home's template stays locked. Each
garden names its template, and a new garden starts on the shipped Garden
template; Agent and Code Tendy boards use the shipped ones.

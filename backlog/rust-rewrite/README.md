# Rust rewrite

Tend and its stations move to Rust, toward Tendy, board artifacts and the
backlog. Views become agent-driven: stations and agents emit catalog data; the
UI renders it from one fixed component catalog. Nothing here touches ai-sharing,
`~/.config/tend` or the installed app.

## The story (Brian, 2026-11-02)

Tendy loves gardens. He loves them so much that he keeps a garden of gardens, and calls it Home.
Home is built like any garden, with its own tools, rules and Tendies. What sets it apart is that
every other garden grows inside it, and that he tends it himself, in a scarf nobody else wears.

He is also a bit full of himself, so the gardens are worked by clones of him. A clone is smaller,
because it was only just planted. Each one gets a scarf, and the scarf is what makes it good for
the job: the tools it may use and the rules it keeps. When the work changes, he changes the scarf.
Some clones think and talk. Others only follow their rules.

A clone tends its garden the way Tendy tends Home. It can plant smaller clones of its own, and
those can plant theirs. It is the same thing at every level, which he finds very satisfying.

So there is a pecking order. A clone answers to whoever planted it. When a garden gets stuck, its
rules try first, then the original at Home, then you. At Home, a new garden goes in when you say
so. The decisions are yours.

What you are looking at is his garden of gardens. Open one, and you are looking at that garden.

## Gardens all the way down (Brian, 2026-11-02; overrides the model below where they differ)

- **A garden is what you look at.** There is no board: every view is a garden, laid out by its
  template as a fitted grid of regions. A garden may show the gardens inside it, one level deep,
  if its template says so. Home does; that is all that is special about its view.
- **Every garden is tended by an agent or by code.** Home's Tendy tends Home. A worker tends its
  own garden. A **code garden** is tended by a code Tendy: Billing's wears one scarf holding
  Billing's rules, and Pantry tends its own. The rules do the work; they call an agent only where
  they mean to, so Home's Tendy does not have to step in. A code Tendy is never a lead, because it
  never calls a model. **There are still no leads.**
- **Tend doesn't refuse a second Home Tendy, for now** (Brian, 2026-11-03: "I would not refuse it for
  now, just to see if we find a usecase.").
- **A garden with no rules** has a code Tendy with empty rules, which shows the garden through its
  template and does nothing else.
- **A Tendy stands in the garden above the one it tends.** Hand-offs, settings and what a scarf
  keeps are found by looking in that garden and upwards.
- **Creating a garden is a tool on a scarf**, like any other power, and only within the caller's
  own garden. Home's Tendy can only suggest one: at Home, Brian creates it.
- **Every garden has a colour and a lifecycle.** A worker's colour comes from its scarf. A goal is
  something a template may show, not something a garden must have.
- **One garden, one machine.** A garden lives on one machine, chosen when it is created, and everything
  in it runs there, as TS stations do. Home sits on the Mac and shows the gardens on every machine.
  Work that needs two machines is two gardens, crossing through Home.
- **Settings are part of Home's garden.** A garden's own settings are only what it changes.
- **Scarves are a fixed catalogue for now**, shipped with Tend; which ones a garden uses is Brian's
  config. Knitting, where a Tendy with the right tool proposes a scarf or tool and Brian locks it in,
  comes later and is on the work list. Hot reload is a development tool only.
- **Layouts are not knitting.** A garden's Tendy iterates its board and saves components and
  templates with its own tools, into the person's library. There is never a template screen
  (Brian, 2026-11-04: "There will never be a screen."; run sheet step 9g (c)).
- **A garden inherits no scarf.** Settings and stores look upward; scarves don't. Outside Home, a
  Tendy starts in, changes into or holds a role in only a scarf its garden picks itself.
- **Sprites:** one base and a recolour per colour. No rings. A code Tendy has no ring either.
- **Code still says `Board`.** Those names go after the screen round.

## The model (decided by Brian 2026-10-28)

This is the charter. It changes only by Brian's ruling.

- **Tendy**: something that does work in a garden. It is either an **agent**
  (judgment, a conversation) or **code** (rules only; it never calls a model).
- **Scarf**: a set of **tools** and **rules**. Tools are the agent tools we
  know. Rules are code that runs on events, uses tools and Tendies, and can hold
  the wearer to something ("done is refused until `fileFollowUp` is called"). An
  agent Tendy or a code Tendy wears a scarf, and the scarf says whether it is
  code-only. A Tendy wears exactly one scarf.
- **Garden**: its tools, its rules, and the Tendies wearing its scarves. Tools
  are general and live in one shared library of tools and rules. Home has every
  tool, and a scarf can combine any of them. A rule can belong to the garden
  itself, but every rule has a wearer: garden-level rules are worn by a code
  Tendy, such as the Lander.
- **Settings** are Brian's buttons. They are set once in Home, and every new
  garden starts with Home's settings; a garden changes only what differs, and
  nothing is set again per garden.
- **Home**: the top garden. No garden inherits its scarves: each garden picks
  its own (Brian, 2026-11-02). No
  tool belongs to a scarf: every tool is its own crate that any scarf can
  pick, the overseer tools included. The Home Tendy is an agent in Home
  wearing the Home scarf. Pantry,
  Tunnels, GitHub (rate limit, PR verbs, placing PRs into gardens) and the
  Safety gate are code Tendies in Home. The Safety gate starts an agent Tendy
  wearing the Safety reviewer scarf for whatever its rules leave open.

**Gardens.** Rules are not fenced to their own garden, and there is no
one-writer rule or lease. Cross-garden work is rare; when an agent needs work
done in another garden, it goes through the Home Tendy (Q7).

**Tend hosts every Tendy** and owns the gate every tool call passes through.
A code Tendy is Tend running its rules, not a separate program.

**Code Tendies** use the same sprite as agents. Talking
to one opens its log and its buttons; there is no chat. Home's code Tendies
always sit in a region of Home's garden, one line of state each; they are not
counted among agents, and one that needs Brian also comes up beside his asks. They
have the same states (working, stalled, waiting on you, done). A crash gets one
restart, then it stops; this is new code (today the Safety reviewer restarts
forever with backoff). A stopped Safety gate shows as a Tend-wide outage,
because every gated call then fails closed.

**Every view is a garden** (Brian 2026-10-28; in garden words, Brian 2026-11-03:
"the board is no longer, the view we have is the garden. We are literally seeing
Tendy's Garden of gardens"). There is one kind of screen: a garden, laid out by
its template, which places regions, and each region is a catalog component.
Home's template is the most powerful and is fixed, but it is just a template,
not a special case: no code path branches on "is Home".
- An agent's view is its own garden (Brian: "I do think that should
  be the agent's garden because that agent should be a mini tendy clone").
- Settings is part of Home's garden, not a view of its own (Brian:
  "hmm why not just part of home's garden?").
- Pantry, Tunnels, gardens and asks are regions. An ask is a card region in the
  asking agent's garden, and Home's asks region collects them.
- The current garden's Tendy floats at the bottom right on every view, and a
  click opens its chat (Brian, 2026-11-03). It is not shown where that Tendy's
  chat is already on screen (an agent's own garden). A garden with no Tendy of
  its own shows Home's.
- Every view is a fitted grid of regions, including what agents draw; there is
  no pan/zoom canvas. Templates are user config kept in the daemon; Home's ships
  with Tend and is locked, but is stored like the others.
- The phone renders the same gardens with the regions stacked in one column.
  Navigation opens gardens, and the breadcrumb is the garden path.

**Gone as concepts:** "core" (the runtime is just Tend; the part an agent
reaches is the tools every Tendy has), "utility", "machine service", "garden
code", and a Plan board utility.

**Rules are Rust**, compiled into the daemon. Runtime-loaded rules are deferred.
**Testing:** each rule is tested through its interface against fake tools and
Tendies, and a garden's mix of rules and settings is tested as a set.

## How it is built

- **A parallel app on `main`, not a feature branch**, in [`dioxus/`](../../dioxus/README.md).
  Small reviewed slices land on `main` (rebase, no PR).
- **The TypeScript/Tauri app stays the product** and fully working until the
  Dioxus app is stable enough for Brian's daily work. Both stay until then;
  "Tauri goes" below describes the end state, not a deletion during the build.
- The two share no code; the only seam is the wire contract. `dioxus/` has its
  own gates, is outside the `bun test` shards and never in a release, and runs
  isolated (own data folder, its own daemon instance).

## Decided (2026-10-27)

- **UI: Dioxus 0.7 is the app runtime on desktop and mobile; Tauri goes** (once
  the Dioxus app is stable).
  Components from `dioxus-primitives` (DioxusLabs/dioxus-components): Leptos has no
  maintained Radix/Base port. The debate leaned towards keeping the Tauri shell
  with a Dioxus web build; Brian ruled it out (2026-10-27): the rewrite is already
  whole, so avoiding a shell rewrite is no reason. UI code runs native, no wasm in
  the app. The Tauri-free half of `native/tend-shell` (daemon supervision, uds
  bridge, seal, connection, updater core) becomes plain crates; the
  Tauri glue (updater signing/swap, barcode scanner, deep links, pairing,
  notifications, window-state, single-instance) is rewritten on Dioxus/wry/tao.
  The same UI crate also builds for web, only to drive component tests in
  Playwright WebKit. Pin 0.7.x: `dx components` is broken in 0.8.0-alpha.3.
- **Dioxus over GPUI** (debate 2026-10-27): GPUI has no iOS/Android and no web
  engine for agent `html` pages; the phone carries Tendy, boards and backlog, so
  one renderer for both wins. Taken from GPUI's side: a shared accessibility test
  suite for our components (module A3 owns it: axe in the WebKit lane over every
  catalog entry).
- **Toolchain from mise only**: the root `mise.toml` pins Rust with
  `wasm32-unknown-unknown`, `dx` 0.7.10, `wasm-bindgen` and the rest; `mise exec --` runs a
  command with them. Mise itself is the one Homebrew install (Brian, 2026-10-29).
- **Stations**: port Workers, PRs and Pantry first, as they are; then turn those
  into scarfs; then add the rest straight in scarf shape. Not both at once.
- **Station loading**: ported stations are Rust compiled into the daemon. `dx serve
  --hotpatch` is a dev loop only (Subsecond is debug-only and needs `dx`); runtime
  loading of agent-written stations (WASM) is decided when scarfs need it.
- **No Tend-authored JS**: replace JS islands with Rust where a fit exists. JS
  stays only at the agent-program boundary (Pi, Claude Code, Codex, OpenCode,
  and the QuickJS isolate in the daemon (D30), so Tend's `agent`/`parallel`/`pipeline`
  shim for workflows is allowed there; Brian 2026-10-28, and 2026-11-01: "Let's do
  1b now. Check my claude code codemode mod, it uses quickjs"), inside Dioxus's own
  glue, and in sandboxed agent-authored board pages.

## JS islands survey (2026-10-27)

| Today | Choice | Why |
|---|---|---|
| Mermaid 12 | **merman** 0.9.2, port now | Targets Mermaid 12 parity on upstream fixtures, Zed uses it. Without its EPL-2.0 ELK feature (spike 5). |
| Markdown preview | **comrak** or pulldown-cmark, port now | Pure render to HTML. |
| xterm.js | Dropped | No terminal: no Take over and no Shell (Brian, 2026-11-03). |
| CodeMirror 6 | keep for now | dioxus-code-editor is a thin textarea (no virtualisation, undo, search). Revisit with ropey + arborium. |

## Phases

Build order and parallelism: [`modules.md`](modules.md) splits the plan and the ports into modules agents build in parallel, in waves.

0. **Spikes** — `issues/00-spikes.md`.
1. **Proof of concept** — wire types generated from `packages/tend/src/catalogue.ts`;
   the shell's Tauri-free code split into crates; a Dioxus desktop app that shows a
   real session's board and chat from a Rust client of the current daemon's wire,
   against its own isolated daemon instance. **Done when that works end to end.**
2. **Simplify pass** — before building the Tendy-shaped app. Over logic, rules and
   UI, produce:
   - **Sort to the model**: every module named as a tool, a rule (and the Tendy
     that wears it, in which garden), or Tend itself. The charter is "The model"
     above.
   - **Base scarfs for launch**: Workers, PRs, Pantry, plus the ones Brian picks.
     Launch = that list working on desktop and phone.
   - **Simplification ledger**: per module, what is merged or dropped and why.
     Removing a feature is a proposal to Brian, never silent. Line counts are
     information, never targets.
   - **Port or rebuild**: every feature's verdict, decided by Brian, is in
     [`port-rebuild.md`](port-rebuild.md).
3. **App** — the catalog as one Rust enum rendered by one `match`; board,
   chat, desk, Tendy companion; then Dioxus mobile with pairing and the scanner.
4. **Daemon in Rust** — same wire, feature by feature, gated by the Rust
   acceptance crate (`dioxus/tests/acceptance`, module C9): one scenario per
   known-issues group, written before the daemon is built. Today's Bun
   `tests/acceptance` drives stations and cannot run against Rust.
5. **Scarfs** — port Workers, PRs, Pantry; make them scarfs; then the rest of the
   base set.
6. **Switch over** — the Dioxus app becomes the product; only then is the
   TypeScript/Tauri app retired.

Every step: failing test first, `/simplify` pass, deep modules behind small interfaces.

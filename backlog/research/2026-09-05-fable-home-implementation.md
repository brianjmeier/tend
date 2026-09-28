# Fable Home implementation — UX-04 (TDA-04 · TDA-17 · TDA-18 · FixEmptyStage)

> *Written by Fable 5.1 on 2026-09-05 as the builder's evidence report for the
> bounded UX-04 frontend slice, updated the same day after the independent review
> (two verified findings, the phone's empty Home, the docs link). Codex reviews
> code, integration and behaviour independently; nothing here closes UX-04 or
> claims pixel fidelity. Source is frozen for rereview as of the "Review
> corrections" section below.*

Owned paths this slice: `packages/renderer/src/shell/{Shell.tsx, SettingsPage.tsx,
palette-index.ts, Sidebar.tsx}` and their tests (`Shell.test.tsx`,
`Shell.screens.test.tsx`, `palette-index.test.ts`, new `SettingsPage.test.tsx`),
plus five assertions in `packages/renderer/src/app/App.test.tsx` that pinned the
old resting stage. `HomePage.tsx` and `PhoneSettings.tsx` were in the first
ownership list but needed no change and are untouched. No backend, SDK, protocol,
native or shared-kit file changed. Nothing is committed.

Snapshots: the first pass's pre-edit copy of the five originally owned sources is
under `/private/tmp/tend-fable-home-before/` (written through the Write tool; its
`Shell.tsx` line 1051 holds a literal NUL byte where the source spells the
six-character escape for NUL — the one known slip). The review round's complete
byte-accurate pre-fix snapshot is root's `/private/tmp/tend-fable-home-review-before/`.

## What the cards asked for, and what exists to answer them

The reference cards were read from the local export
(`/private/tmp/tend-home-reference/{FixEmptyStage,ProposalsShell,ProposalsSettingsMenus}.dc.html`),
limited to TDA-04, TDA-17, TDA-18 and FixEmptyStage. The original artifact and
native windows were not inspected (the Mac was locked both times this session
reached that point); no claim of artifact match.

Renderer-visible seams today: the snapshot's contexts (`frame`, `pendingVersion`,
`sessions`, declared `actions`), `machinePins` (`contextId · pinned · declared`),
and the client verbs `reloadContext` (only for a waiting `pendingVersion`, through
the App's `onReload`), `releaseContext` (`onRelease`), `retry`, `updateSettings`,
`dispatchAction`. The approved `contexts.load` API is now merged, but this
Home/settings slice does not yet invoke it: Add remains explicitly unavailable
until its UI integration and the CB-01 builder are implemented. There is no
rebuild-on-demand, no Reveal (Brian dropped it, ledger 106), no Remove, and **no
machine-level reachability on the wire** — a context's `frame` is that context's
fact alone.

## What was built

### TDA-04 / FixEmptyStage — the resting stage (`Shell.tsx`)

The stage with no panes says what its presses do, by how many contexts exist:

| Contexts | Presses | Mono line |
| --- | --- | --- |
| 0 | `EmptyState` leaf · "No contexts yet" · primary **Add a context…** → opens Settings › Contexts | none |
| 1 | primary **Home layout** · quiet **Open <title>** (opens the page directly) | see below |
| many | primary **Home layout** · quiet **Open a context ⌄** (a menu button) → menu of titles with session counts | see below |

The one mono line: `⌘K jumps anywhere` when a Home layout is saved; `No Home saved
yet · ⌘K › Save layout as Home` when none is (touch pointers read `Jump to…`
instead of `⌘K`). **Home layout** keeps the ruling (ledger 25 c / 51 b): the saved
panes, or one empty pane when none is saved — the line says which beforehand.
The docs anchor left the stage (FixEmptyStage 2); nothing on it is a link, so
nothing is underlined at rest. Presses take the 36px touch size under a coarse
pointer.

**Open a context ⌄** is a real menu button (review finding 2): a plain `<button>`
in the kit's quiet-press look carrying `data-menu-trigger` (so the dismiss hook
leaves the press to the click and one press toggles once), `aria-haspopup="menu"`
and `aria-expanded`. ↓ opens straight into the list; the first item takes focus
when the menu opens; ↓ ↑ Home End walk the items by focus; ↵ / Space on an item is
its click; Esc (and an outside press) closes; when the menu closes with focus
dropped, the trigger takes it back — never when a pick moved focus into the page
it opened. The menu sits under the presses and the mono line.

Related truth fixes in the same file: ⌘K / Home's **Add a context…** lands on
Settings › **Contexts** (it opened Appearance); the sidebar's section `+` ("Add to
Workers") opens the page **with its intake request**, the same road ⌘K's primary
action takes. `openSettingsAt(section)` is the one path the machines foot, ⌘K, the
empty stage and the phone's empty Home share; on the phone it opens the section as
its own tab (ledger 252).

### The phone's empty Home (`Sidebar.tsx`, review scope expansion)

With no context at all, the phone's Home (the sidebar as a screen) now shows the
same empty voice as the desktop's resting stage under the bar and the Inbox row:
leaf · "No contexts yet" · primary **Add a context…** (36px) → Settings › Contexts
through a new `onAddContext` handler. A populated Home is the sections, exactly as
before; the bar's search · archive · settings still stand on the empty one.

### palette-index.ts — the rows the Home page and ⌘K share

- **Home layout** sub is `homeLayoutSub(homeSaved)`: `the saved panes` or
  `nothing saved yet · one empty pane` (new optional `PaletteWorld.homeSaved`).
- **Add a context…** (ellipsis) with sub `Settings › Contexts`, keywords
  `new context`, `create`.
- **Documentation** row (`run: { kind: "docs" }`) opening `DOCS_HREF` through the
  shell's external-link port, or the browser's own window in the harness.
  `DOCS_HREF` is now **`https://github.com/brianjmeier/tend/tree/main/docs`** — this
  repository's `docs/` (the remote is `git@github.com:brianjmeier/tend.git`; the
  old `brianmeier/michiadas/tree/main/tend/docs` link was stale). The repository is
  private: an anonymous read-only browser navigation on 2026-09-05 lands on
  GitHub's 404/sign-in page for both the new and the old URL, so a signed-in
  reader is required; the new link is the real source, the old one was not.
- Context rows count `1 session` / `N sessions` (`sessionCount`).

The twelve-row section cap (page 1) is untouched: in the four-context fixture the
untyped Actions list is exactly full, so Documentation (last) appears when typed.

### TDA-17 — Settings › Machines (`SettingsPage.tsx`)

One row per machine, grouped from the pins (`machineRows`): bolt · machine ·
`N contexts`, then the contexts on it. **The machine row carries no health word**
(review finding 1): the wire says nothing about a machine's own reachability, and
a context frame is that context's fact — a removed local context is
`context-unavailable` ("No directory declares…") while its daemon is fine. Each
context under a machine prints its **own observed standing** (`contextStanding`,
the same as the Contexts tab: the frame's word, else `reloading` · `outdated` ·
`active`) and, for a failing frame, the frame's detail as text. A pin whose
context the snapshot no longer carries prints `not on the board` — the pin is the
only evidence. An adrift context (declared elsewhere) shows `declared <machine>`,
a **Release** press and the sentence (`releaseSentence`): *Releases Pull requests
from dev-brian; its next load moves it to local.* With live sessions the press is
held and the sentence says *2 live on dev-brian — kill or archive them first.* A
release in flight holds the press (`busy`). Every sentence is printed text, not a
tooltip.

### TDA-18 — Settings › Contexts

Under the directory field: a **Discovered** plate and one row per context — dot ·
title · machine · standing · **Reload** (only while a version waits and no reload
is in flight) · **Open**. A failing frame prints its detail under the row as the
loud `Banner`. Then an **Add a context…** press, printed and dimmed, with the
reason in words: *Adding a context from here is not available yet. A directory
under the contexts directory holding tend.context.ts is discovered on its own.*
and the **docs** link. Rebuild-on-demand, Reveal and Remove are not drawn —
nothing exists behind them.

## Decisions

- **Creation is discoverable, never fake.** Every "Add a context…" (desktop stage,
  phone Home, ⌘K, Home page) leads to the one panel that says what is available;
  the press that would create is disabled with its reason as visible text. When
  `contexts.load` lands, the truthful hookup is a context action (CB-01) surfaced
  through the existing `actions` → palette rows, or enabling this press — no new
  Shell prop, product API or workflow meaning was added for it.
- **Machine rows print observed context status, never inferred machine health.**
  Grouping and Release semantics are retained; `connected` and `unreachable` at the
  machine level are gone.
- **Home layout stays enabled with nothing saved** (ruling 25 c / 51 b); the
  stage and the palette row say the fallback instead of implying panes.
- **The menu trigger is local to Shell**, not a kit change: the kit `Press` cannot
  carry the popup attributes or the trigger mark, so the button restates the
  quiet-press look in one constant beside it.
- **No `title`-only affordances**; every reason is printed.

## Verification

Commands, from the repository root, default `bun`, after the review corrections:

```
bun test ./packages/renderer/src/shell/ ./packages/renderer/src/app/App.test.tsx   → 295 pass, 0 fail
bun test ./packages/renderer/src/ ./packages/kit/src/ ./apps/mobile/web/src/ ./tooling/visual/
                                                                                  → 911 pass, 0 fail
bun run check-types:ui                                                            → clean
```

Earlier in the day (first pass, unchanged since): `check-types:core` clean,
`check-deps` 316 modules clean.

Behaviour-first tests (no mocks, no spies, no globals): resting stage for
zero/one/many contexts; the menu button (pointer press toggles once each way,
`aria-haspopup`/`aria-expanded`, ↓ opens onto the first item, ↓ ↑ End walk, Esc
closes and hands focus back to the trigger, a focused item's click opens its
page); Home layout saved/unsaved; Add a context… landing on Settings › Contexts
from the stage, from ⌘K and from the phone's empty Home, with ‹ back to Home;
`SettingsPage.test.tsx` for pin grouping with no machine-level claim, per-context
standings under a machine, the removed-local-context case (`unreachable` with the
daemon's sentence on the context, nothing on the machine), a pin without a context
(`not on the board`), a build failure's detail under its machine context, Release
sentence/held states, Contexts standings, Reload only when pending, failure
detail, disabled add with reason, docs link, phone row height; phone Settings ›
Contexts and › Machines as tabs.

**Browser checks** (Vite harness on :5199, `playwright-cli`, headless Chromium,
read-only; PNGs and snapshots under the ignored `.cache/evidence/ux04/`):

- Desktop 1440×900, `state=shell&layout=home`: **Open a context** — first click
  renders 5 menu items with `aria-expanded="true"`; second click 0 items,
  `aria-expanded="false"`; a mouse press on the stage outside the open menu closes
  it and opens nothing; `focus()` on the trigger then ArrowDown opens the menu with
  focus on the first item (`Workers`, role `menuitem`), ArrowDown moves to `Pull
  requests`, Escape leaves 0 items, `aria-expanded="false"` and focus back on the
  trigger; ArrowDown ×2 then Enter opens the `prs` page tab and the menu is gone.
- Phone 390×844, `state=shell-empty&layout=m2home`: the bar, the Inbox row, then
  leaf · "No contexts yet" · **Add a context…**.
- Settings › Machines, desktop and phone (`state=shell`): bolt · machine · `N
  contexts`, the contexts under each with their `active` standing and dots; no
  `connected`/`unreachable` word on a machine row.
- The docs URL: an anonymous navigation to
  `https://github.com/brianjmeier/tend/tree/main/docs` reaches GitHub's 404 /
  sign-in page (private repository); `curl -I` answers 404 for both the new and
  the stale URL.

Observed while there, not this slice's: opening the `Pull requests` fixture page
in the harness prints the view's own error boundary ("This context's view crashed
— Cannot read properties of undefined (reading 'length')") above its sessions —
the fixture view bundle, untouched here.

### Test-environment limitation found (for the test-support owner)

The kit's `useDismiss` outside-press path cannot be exercised under the bun /
happy-dom test DOM: `packages/renderer/test-support/test-dom.ts` registers
`HTMLElement` and `Node` as globals but **not `Element`**, so the hook's
`event.target instanceof Element` check throws `ReferenceError` inside its
capture-phase `pointerdown` listener (swallowed by dispatch), and no outside press
dismisses any shell menu in tests — Esc does, because that branch has no `Element`
check. Verified with throwaway probes (deleted): a bare listener receives body
`pointerdown`; `globalThis.Element` is `undefined` while `window.Element` is a
function. The real browser dismisses correctly (above). The one-line fix is in
test-support, outside this slice's paths; the Shell test says so where the
assertion would have been.

### Cleanup

The first pass's single scoped hand pass stands (press-size constant, simplified
fold, removed sr-only count and unused attribute). The review round made only the
focused corrections above; no further cleanup loop was run.

## Phone credential correction — the empty phone Home was unreachable

Independent review traced a guard in `packages/renderer/src/client/use-phone-credential.ts`
to commit `902d829b3` ("reconnect an empty phone world"): a **ready** client state
whose snapshot listed no machine pins called `unpair(null)`, forgetting a fully
authenticated device and returning to code entry. It inferred a missing home from
an empty world instead of from authentication, so the real phone (`PairedRoot` →
`usePhoneCredential`) could never reach the empty Home built above; the Sidebar
evidence was renderer-only.

**Change (`use-phone-credential.ts`).** The zero-pins branch and its header /
inline comments are gone. The effect again acts only on the client's own
refusals: `device-unpaired` forgets the device (`UNPAIRED_SENTENCE`), a
`daemon-build-skew` reloads once through `shouldReloadForSkew`; connecting or
otherwise unavailable states keep the credential for the retry ladder. Explicit
revocation still reaches the hook through the real page client, which maps the
arm's 401 `device-unpaired` (stream, rpc, view bundle, or a refused/unpaired
session renewal) to that state; `session-expired` renewal and transient retry are
unchanged.

**Composition made testable (`apps/mobile/web/src/PairedRoot.tsx`, `main.tsx`).**
The production `PairedRoot` / `PairedPhoneApp` moved out of the entry into
`PairedRoot.tsx` with explicit ports — credential, `fetch` (pairing, session,
stream and heartbeat all ride it), hash/replaceHash, user agent, reload, skew
store, optional stream timers — and `pagePorts(window)` supplies the page's real
defaults. `main.tsx` keeps its boot side effects (shell mark, screen mark, native
scanner, remembered appearance, viewport, dev `?unpaired` harness) and renders
`<PairedRoot credential={deviceCredential} {...pagePorts(window)} />`. No second
test-only composition exists.

**Regression (`apps/mobile/web/src/PairedRoot.test.tsx`)**, red before the guard
removal, green after. It renders the real `PairedRoot` at 390px over a fake
network arm (`fetch`) and a memory credential store, traversing
`usePhoneCredential` → the real `createPageTendClient` and board-stream decoder →
`TendApp`: a typed code pairs (`POST /v1/pair` mints a secret), the session
opens (`POST /v1/session`), the stream (`GET /v1/board/stream`) delivers a ready
empty snapshot → the phone Home shows **No contexts yet** and the credential is
retained; **Add a context…** opens Settings › Contexts (add press disabled with
its reason) and ‹ returns Home; a context arrives and leaves again with the
pairing intact; then the Mac revokes the device — the stream ends, the ladder's
first rung reopens it, the arm answers 401 `device-unpaired`, and the phone forgets
the credential and shows code entry with "This device is no longer paired." The
hook test that pinned the old behaviour now pins the new one (empty ready world
stays paired; the last context leaving stays paired; revocation clears); the
explicit-revocation, skew-reload-once and outage-keeps-credential hook tests are
unchanged and green.

Checks after this correction:

```
bun test ./packages/renderer/src/client/use-phone-credential.test.ts ./apps/mobile/web/src/PairedRoot.test.tsx
                                                                        → 11 pass, 0 fail (2 failed before the fix)
bun run check-types:ui (covers apps/mobile/web/src)                     → clean
```

```
bun test ./packages/renderer/src/client/ ./apps/mobile/web/src/ ./packages/renderer/src/shell/ ./packages/renderer/src/app/App.test.tsx
                                                                        → 341 pass, 0 fail
bun run build:mobile                                                    → built (the usual >500 kB chunk warning only)
```

Evidence gaps for this correction: the native simulator bundle has not been
rebuilt with it, so no native proof is claimed; the dev `?unpaired` harness
bypasses `PairedRoot`, so browser evidence of the pairing path itself is the
composition test, not a screenshot; a real daemon network arm was not exercised.

## Remaining gaps — honestly

- **Original artifact and native interaction unverified.** No pixel comparison,
  no desktop/iPad/phone native run, no hardware-keyboard or camera evidence; the
  Mac was locked when this session could have used it.
- **Machine reachability is not on the wire.** Machines rows therefore say only
  what their contexts report; a truthful machine state needs wire evidence
  (daemon-to-daemon connection state), which is a backend decision, not this
  slice's.
- **Outside-press dismissal is browser-proven only** (test-support `Element`
  global, above).
- **Sidebar `+` → intake** is not DOM-tested: the fixture views mount no
  `RegionIntake`, so the request is observable only through an authored view.
- **Tablet at 820 shows `⌘K`** in the harness because a desktop browser's pointer
  is fine; on a real iPad the coarse-pointer branch prints `Jump to…`. Unverified.
- **Twelve-row cap** hides Documentation from the untyped Home/⌘K list once four
  contexts declare actions; typed queries find it, Settings › Contexts always has it.
- **Docs link in Settings is underlined at rest** by the stylesheet's anchor rule;
  TDA-04's "nothing underlined at rest" was about the stage, which is clean.
- **The docs repository is private**: the link is the real source for a signed-in
  reader and a 404 for anyone else. Whether Tend's docs should have a public
  landing is a product question, not answered here.
- **UX-04 stays open**: `contexts.load` / CB-01 integration and device acceptance
  are incomplete.

*2026-09-23: there is no Inbox on main. The native surface was removed on 2026-09-13 (`0830cbb9`), and Brian removed the concept from the backlog. The Inbox references above are history; see [IR-01](../inbox-revisit/issues/01-a-place-for-what-needs-you.md).*

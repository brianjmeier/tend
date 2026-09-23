# UX-09 — visual review of the failed-view recovery (TDA-01 / FixFailure)

Reviewer: Claude Fable 5.1 (the model this session runs as, per the
session's own attribution), 2026-09-23. Branch `claude/close-gaps-ux` from
`origin/main` @ `615df5b3`. Evidence: this directory — 88 PNGs, the
real-browser probes (`probe.mjs` → `probe.json`, `probe-last-good.mjs` →
`probe-last-good.json`).

## What this is, and what it is not

**This is not the live-artifact comparison UX-09 AC1 asks for.** The
[shared delivery contract](../../../research/2026-09-05-fable-design-audit.md)
requires the build to be compared with the final TDA-01 proposal in the
[live artifact](../../../research/2026-09-05-live-artifact-ui-review.md) at
its reference sizes, and the implementation and visual evidence to be handed
to Codex for code and behaviour review. The artifact
(`claude.ai/code/artifact/5f83af84-…`) could not be opened from this session
(the Artifact read answers "not found / not shared", tried in every pass),
and no Codex review has been run. **AC1's verification half therefore stays
open**, with the live comparison and the Codex handoff as its two remaining
steps.

What this review does establish, with the evidence to show it:

1. The build is **internally consistent** with the product decisions the
   repository records for TDA-01 — the audit's decisions
   (`research/2026-09-05-fable-design-audit.md`: header state slots and
   navigation cues, not banners; renderer failure, failed compilation and
   daemon disconnection distinct; fallback / last-good views and sessions
   preserved; recovery labels describe real operations; one shell-level
   daemon-disconnection indication; local failures in their owning headers)
   and the kit's own reference render of the slot (`KitSheet.tsx` "Header
   state slot (TDA-01, D-17)"). The kit render is the implementation's own
   contract, so this half is a self-consistency check, not fidelity to the
   proposal.
2. AC5's **matrix is captured**: the three failures, daemon loss behind a
   crash, the five recoveries pressed through, the sentence opened, and the
   retained last-good case — light and dark, at desktop 1440×900, phone
   390×844, iPad portrait 834×1194 and iPad landscape 1024×768 — in Chromium
   at those viewports. `success.md` counts browser viewports as geometry
   evidence only; the native iPhone/iPad pass is **not run** (no simulator on
   this box), so AC5 is **partially verified**, not complete.

## How it was checked

- Harness: `visual.html?state=<name>&layout=g6intake` (the Workers page
  alone, past Home at every width) through the repo's camera
  (`tooling/visual/shot.mjs`, `TEND_CHROMIUM` set to the machine's Chromium),
  the recovery states pressed through by `ui=press:<verb>` and the reload by
  `ui=menu:Reload context`, `--wait=2800`. Fixture views built from
  `examples/contexts/brian/contexts` (`tooling/visual/fixture-views.ts`).
- Viewports: the four above (the DK-06 sizes), device scale 1.
- Appearances: light and dark for every state at all four viewports.
- The probes measured what pixels cannot show: element boxes, the popover's
  edges, computed ink, `role`/`aria-*`, the same-element check through a
  Retry, the rail's cue, `document.activeElement` after each recovery, and —
  for the last-good case — the shell's `data-reloading`, the interior's
  `aria-busy`/`inert` and the built view's own plates standing beneath.

## Findings per recorded TDA-01 point

"Observed" means the build does what the repository's record of TDA-01
says; it is not a verdict against the proposal's pixels.

| Point | Observed | Evidence |
| --- | --- | --- |
| A failure is a state of the thing the header names — in the header's slot before the verbs, never a strip | Yes. Desk and both iPads: the slot stands inside `[data-page-header]` before ⋯ (box 289–310×24 at y=52). Phone: the slot is the header bar's own line under the title at x=16 (the gutter), h=36; no strip, no banner. | `view-*-{desk-1440,ipad-*}.png`, `view-*-phone-390.png` |
| dot · word · the verb that really recovers it | Yes. Words "view not loaded" / "view invalid" / "view crashed"; verbs Retry (fetch), Reload (module, only where the shell lends its reload) and Retry (crash), each with "Use default view". `role="alert"`, `data-header-state="broken"`. | all rest images; `probe.json` `buttons` |
| Three failures named apart; runtime frame and daemon loss distinct | Yes. `data-view-failure` = fetch / module / crash. Daemon loss is the shell's one banner ("daemon lost · Retry", `role=alert`) above the dimmed board; the context's own slot stands unchanged beneath, shifted by the banner's 38px; "daemon lost" occurs exactly once in the page text at every viewport. | `view-crashed-daemon-lost-*.png`; `daemonLostCount=1` |
| Fallback / last-good views and sessions preserved | Yes. Under every failure the default interior with all nine sessions stands and works. **Last-good:** with the built Workers view standing and a newer version waiting, Reload context publishes the new fingerprint and its bundle never lands — the built view (its By-state plates) stands whole beneath the shell's reload (`data-reloading`, interior `aria-busy="true"` and `inert`), no failure, no blank, no default interior, at all four viewports, both appearances. After a recovery the built view lands (Retry on a 503, Reload of the pending fix) or the default settles (Use default view). | `view-last-good-reload-*.png` + `probe-last-good.json`; `view-fetch-retried-retry-*.png`, `view-reload-fixed-reload-*.png`, `view-crashed-use-default-*.png` |
| The sentence opens on press (touch, keyboard); the word is its tooltip | Yes. The word is a `button` with `aria-expanded`/`aria-controls`; pressing opens the detail (`data-header-state-detail="open"`), Escape folds it. Desk/iPad: the card hangs from the slot's right end (420px max). Phone: pinned at x=16, right=374, mono fact voice. | `view-crashed-sentence-open-*.png`; `probe.json` `popover` |
| Pending visible, duplicate presses refused, focus kept | Yes. Reload while the reload is held: `aria-busy="true"`, the S leaf in the press, the press stays focusable and focused (activeElement = Reload), not disabled. A Retry that crashes again keeps the **same** slot element (`sameElement=true`), focus on Retry, sentence "draw 2: …". | `view-invalid-reload-busy-*.png`, `view-crashed-again-retry-*.png` |
| Focus handed to the slot's home when it leaves | Yes. After Use default view, a Retry that lands and a Reload that lands: `document.activeElement` = `h2#context-title-0` "Workers" at all four viewports. | `probe.json` `active` |
| Keyboard order | Yes. Tab: word → Retry → Use default view → out of the slot. | `probe.json` `tabOrder` |
| The rail's cue: 6px dot beside the count, the word for a reader, the sentence as tooltip; goes with the recovery | Yes on desktop, where the rail stands beside the page: `[data-section-cue="broken"]` 6×6, `sr-only` word, `title` = sentence; the sidebar has no `role=alert`; gone after Use default view, a landed Retry and a landed Reload. On phone and iPad the rail is Home / a slide-over and is never on screen with the page, so the cue was not photographed there. | `view-*-desk-1440.png` (rail), `*-retry-desk-1440.png` (no cue); `probe.json` `cues` |
| Ink and tokens, both appearances | Yes. Word ink `text-red`: light rgb(185,66,55), dark rgb(240,138,126) — the palette's red pair (contrast pinned by `tokens.test.ts`). Quiet presses on `border-line-strong`; the card on `bg-surface` with `shadow-pop`. | `*-dark-*.png` |
| Phone treatment | Yes. Presses `size="touch"` 36px (66×36 Retry, 139×36 Use default view), the slot at the 16px gutter, the card capped to `100vw − 32px`. | `*-phone-390.png` |
| iPad treatment | **Difference, not a pass.** The iPad renders the desktop header (`HeaderState` sizes its presses `phone ? "touch" : "sm"`), so the recovery verbs are 24px presses (52×24 / 123×24) beside a 28px ⋯ on a touch screen (`useScreen` marks a tablet `touch: true`). TDA-01 as recorded says only that the phone's bar has touch-height presses; it does not settle the tablet. Filed as a follow-up (touch reach of header verbs on iPad — UX-01's scope); the slot's geometry is otherwise the desktop's. | `*-ipad-portrait-834.png`, `*-ipad-landscape-1024.png` |

## Defect found and fixed

**The harness mounted the app twice**, so the evidence for the recovery
cases was wrong before this pass: `apps/desktop/visual.html` loaded the entry
under the `/tooling/visual` alias URL, and React Refresh's footer imported
the same file by its resolved `/@fs/` id — two URLs, two modules, two
`TendApp`s on one root. The orphaned first tree kept its effects: a failed
view's cue it reported never left the rail after Use default view or a Retry
that landed, and the fake client's counted fetches were spent twice, so
`view-fetch-retried` landed by itself before any press. The renderer was
right all along (RegionView.test "…forgotten with its recovery", Shell.test
"Retry that draws clears it"). Fix: a relative import as the mobile harness
does, the alias removed. `tooling/visual/src/harness-entry.test.ts` drives
each harness page through its own Vite server the way the browser does and
collects every URL the entry is fetched by: exactly one (it reports two on
the old page and config). No renderer or kit behaviour changed.

## Observations, not defects (follow-ups listed in the closing report)

1. iPad: the recovery verbs are 24px presses in a touch context (the row
   above).
2. The rail's section label truncates ("Wor…") at the 244px rail once the
   machine pin, the attention count, the count and + stand; the cue adds
   ~10px. Pre-existing rail density, also without the cue.
3. On the phone the cue can never be seen: the page and Home are never on
   screen together, and a renderer-local failure is only known once the
   page renders. Inherent to "never persist a client render failure"; noted
   so nobody looks for it.
4. While a context reload is in flight the page shows nothing of it: the
   interior is `inert` and `aria-busy` with no visible treatment (the word
   "reloading" is Settings' only). A generic wait, so UX-10's.
5. Harness drift: `state=shell&layout=s2contexts` renders the example PRs
   view crashed ("rows is not iterable") because the Stage-2 PRs draw no
   longer matches `examples/contexts/brian/contexts/prs/tend.view.tsx`.
   Unrelated to UX-09; the UX-09 states open Workers alone.

## Not run

- **The live TDA-01 artifact comparison** (AC1): the artifact is not
  readable from this session. Needs an account that can open it, or the
  artifact shared with this one.
- **The Codex review handoff** (AC1, delivery contract): not run.
- **Native iPhone/iPad and screen-reader pass** (AC3, AC5): no simulator on
  this box. The phone/iPad captures are Chromium at the device viewports,
  which `success.md` counts as geometry evidence, not native keyboard,
  screen-reader or touch evidence. Touch and assistive behaviour is proved
  in jsdom (`panes.test.tsx`, `RegionView.test.tsx`, `ContextPage.test.tsx`)
  and by the probes' roles, focus and boxes.

## Verdict

The build is internally consistent with the repository's record of TDA-01
at all four viewports in both appearances, for the three failures, daemon
loss, the five recoveries and the retained last-good case, with one
recorded difference (the iPad's 24px verbs) and the harness double-mount
fixed so the evidence is of one app. **Visual fidelity to the TDA-01
artifact is not verified**, and AC5 is partially verified pending the native
pass: neither is closed by this review.

## Reproducibility

Two first-pass captures were re-taken through `bun run shot` against a
fresh harness (`view-crashed` 390×844 at rest, `view-fetch-retried`
1440×900 pressed through `ui=press:Retry`, `--wait=2800`) and are
byte-identical to the committed PNGs (`cmp`). The second pass added the
dark iPad recoveries and the last-good case through the same camera
(`ux09-capture-2.sh` in the session's scratchpad; the commands are the
`shot.mjs` invocations named above).

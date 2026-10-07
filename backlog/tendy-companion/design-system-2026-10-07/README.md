# Tend / Tendy component canvases

October 7, 2026. **Local design-only HTML: 22 boards, eight stations, 96 public
visual component families, 126 sections and 385 specimens.** Application code
is unchanged.

## Open the canvases

Open [index.html](index.html) in a normal browser. The index supports canvas pan/zoom, station/shared-kit filters,
component search, a list view and full-size board links. Each board is also a
standalone HTML document; fonts are embedded and images use local assets.

The task's folder-scoped preview is [http://127.0.0.1:8878/](http://127.0.0.1:8878/).
The in-app browser does not allow `file://`; the preview serves only generated
HTML/screens/assets, binds loopback and denies other repository/application
files. It performs no SDK calls and exposes no actual pairing credential.

To restart that optional local preview:

```sh
python3 -B backlog/tendy-companion/design-system-2026-10-07/serve-canvases.py --port 8878
```

## Latest main NIGHT integration

The [Last night board](screens/21-night-results.html) and new Today/Workers
sections consider all twelve NIGHT tickets from freshly fetched main
`eefa7d2ae`. Select **Night** in the index, or search `NIGHT` / `Double`.
[NIGHT integration spec](../night-integration-2026-10-07.md),
[discussion record](../design-discussion-2026-10-07.md) and
[source receipt](night-source-review.json) separate recorded facts, proposed
UI and runtime work still owned by those tickets. This adds no ninth station.
The original kit/station inventory remains grounded in the preserved candidate
at application base `41a82ffe8`; it is not a wholesale latest-main inventory.

## Station boards

| Station | Board | Coverage |
| --- | --- | --- |
| Today | [11-today.html](screens/11-today.html) | Header and inherited companion; Goals/live view; planning/timeline/proposals; meetings/AFK/Night; Needs you/Catch up/Log; reports and authored settings |
| Workers | [12-workers.html](screens/12-workers.html) | Grouped roster/folders; selection/carry; tidy proposals; new-worker draft; questions/handback; Files/Board/Chat desk; file tree/finder/editor/reveal cues |
| Pull Requests | [13-prs.html](screens/13-prs.html) | Filters/mode rails; stacks/plates; landing gates; worker/detail cards; draft review; held decisions/answer/Undo; board/conversation composition; confirmation states |
| Backlog | [14-backlog.html](screens/14-backlog.html) | Filters/defaults; prioritized/nested ticket rows; carry/priority; detail and Next; specs/proposals/subissues; crew/conversation; project refinement |
| Shells | [15-shells.html](screens/15-shells.html) | Devbox intake; empty/open/resting sessions; rename/menu; terminal handover/revive and failures |
| Tunnels | [16-tunnels.html](screens/16-tunnels.html) | Valid/invalid port intake; tunnel rows/close; remote/script/refusal states; Devbox requests |
| Pantry | [17-pantry.html](screens/17-pantry.html) | Database pool/states; leases; queue/strays/events; only the actual authored machine/max/list/CLI settings |
| Retrospective | [18-retrospective.html](screens/18-retrospective.html) | Runs; Q1–Q8 findings/severity; discussion; proposed criteria Copy/Discard; kept facts/friction improvements; missing/gone states |

## Shared UI and foundations

The user calls this surface `tend/ui`; the current public barrel exports it as
`tend/kit`. This is a visual translation, not an API rename.

| Board | Visible families |
| --- | --- |
| [00-foundations.html](screens/00-foundations.html) | Palette, print/wordmark voices, 32/24/16 markers, context versus status, desktop/touch rhythm |
| [01-controls.html](screens/01-controls.html) | Press/IconButton, links, switch/segmented, chip/state/CI/kbd/refusal, icons/tool/program marks and tips |
| [02-navigation-rows.html](screens/02-navigation-rows.html) | Sidebar/header/tabs, rows/plates/PR gates, subagents/linked cards, empty states, carry/drop and region layouts |
| [03-conversation.html](screens/03-conversation.html) | Human/agent/Messages, composer/footer, sending/continuation/refusal, trace/tool/diff, choices/secrets, widgets/activity/loading |
| [04-menus-feedback.html](screens/04-menus-feedback.html) | Menus/context/choice, palette/search, banner/toast/suggestion, explicit confirmation |
| [05-intake-settings.html](screens/05-intake-settings.html) | Intake fields/choices/phone layouts, region actions, station settings/refusal, requests and opaque input/result |
| [06-providers-files.html](screens/06-providers-files.html) | Programs/models/legacy availability; editor dirty/conflict/completion/cues; Markdown/code/diff/media states |
| [07-board-time.html](screens/07-board-time.html) | Board tools/tabs/zoom/selection/presence/palette; loader/wait/expiry; hour rail/bands; terminal/native/QR exceptions |
| [08-companion.html](screens/08-companion.html) | Approved rounded local tray, click-to-compose, source notices, retained draft, minimized/unknown/Open/Clear and reaction/color references |
| [09-states-responsive.html](screens/09-states-responsive.html) | Normal/selected/focused/pending/refused/empty/unavailable/conflict; long content; narrow and proposed dark counterparts |
| [10-shell-settings.html](screens/10-shell-settings.html) | Shell hierarchy/panes/frames; current appearance, program/machine and keyboard examples |
| [19-platform.html](screens/19-platform.html) | Phone Home versus tablet drawer; chat tray; terminal/touch keys; QR/native scan; connection/key/grant convergence and daemon failures |
| [21-night-results.html](screens/21-night-results.html) | Proposed pre-narrative ledger; 10 drafts / 4 waiting workers / 1 program request; inactive versus outcome; failed feed; existing double handoff and held authority; bounded diagnostics; phone and notice continuity |
| [20-coverage.html](screens/20-coverage.html) | Every public pixel family mapped to its boards, station counts and explicit nonvisual exclusions |

## Design rules carried forward

Warm near-white surfaces, dark ink, fine separators, soft lavender/dark-plum
controls and modest rounding. Context accents: Today sage, Workers lavender,
Pull Requests ochre and Backlog rose. Bodies remain cream, sprouts green,
inherited Tendy canonical purple. Context color never asserts ownership,
capability or coverage.

Use ordinary station layouts. The leaf belongs only to Tendy's small
notice/composer surface. Clicking the character opens its exact existing
conversation; no persistent Talk pill. Ordinary program/worker rows use their
program/neutral mark, not an unexplained 16px Tendy. The 32/24/16 marker grammar
is reserved for explicitly identified companion/station/tender roles.

Status, board authored colors, selection and agent presence remain separate
channels. Busy is not automatic disablement. Disabled actions retain specific
reasons; drafts and recipients remain visible. Tend machinery, an authored
station and an actual agent keep their attribution.

The borders surrounding specimens organize a design-system canvas; they are
not a new requirement for nested cards in the product. Terminal ANSI/code
metrics, native semantic controls, vendor identity, QR quiet zones and authored
board geometry remain intentional exceptions.

## Verification and limits

- Source inventories covered all eight stations and the public kit. Hooks,
  models/controllers, types, SDK operations and nonvisual TendViewProvider are
  not invented as independent visual components.
- The in-app browser rendered the original 21 boards at their designed 1600px
  width, then the new NIGHT board and three changed Today/Workers/coverage
  boards. The combined record covers all 22 current files.
  Final DOM checks found zero missing images, page overflow or overflowing
  specimen containers. Six narrow-layout issues were repaired and retaken.
- Browser checks exercised station filtering (eight boards), component search
  (`FileEditor`), list view and fit zoom. Frame heights use measured content so
  file-based viewing does not depend on cross-frame DOM access.
- Nine principal text/control token pairs exceed 4.5:1 in the local study.
  This is not whole-product accessibility or production contrast verification.
- Astra reviewed six actual rendered detail captures and found no material
  visual blocker. Independent source/semantic review closed the reported P1s:
  no invented inherited-read switch or manual pairing input; no implied tender
  coverage on ordinary workers; failures have the correct machinery/owner
  source; proposed per-session behavior is marked as proposed.
- [Manifest](manifest.json), [final layout checks](evidence/final-layout-checks.json),
  [contrast samples](evidence/token-contrast.json) and the JPEG captures in
  `evidence/` provide the design-artifact evidence.
- These are static specimen drawings. No real station action, agent run,
  granting, enrollment, physical-device, keyboard-occlusion or Tend runtime
  acceptance test ran. Dark/narrow examples are proposed visual counterparts.

One minor editorial note: the controls state strip names Rest alongside its four
variant buttons; Rest is demonstrated in the neighboring hierarchy sample.

The static specimens' hash-only links are visual examples. Actual canvas and
cross-board links, including the retained Worker source anchor, resolve locally.
The NIGHT review corrected an overly wide notice demonstration to a compact
right-aligned companion specimen; its measured outer/tray widths are 620/470px.
Those specimen dimensions are not new production-size requirements.

## Files and reproducibility

The component-canvas request authored this design-artifact directory. The
subsequent NIGHT/backlog request also adds linked discussion/spec records,
preserves historical images and packages the earlier implementation evidence.
`canvas.css` and `specimen.py` are design authoring helpers; the four board
generators write static files, not Tend application components. `build-index.py`
creates the local navigator/manifest. No application package or station source,
dependency installation, PR, merge or daily-driver configuration changed.

```sh
python3 -B backlog/tendy-companion/design-system-2026-10-07/kit-boards.py
python3 -B backlog/tendy-companion/design-system-2026-10-07/station-primary.py
python3 -B backlog/tendy-companion/design-system-2026-10-07/station-support.py
python3 -B backlog/tendy-companion/design-system-2026-10-07/root-boards.py
python3 -B backlog/tendy-companion/design-system-2026-10-07/night-board.py
python3 -B backlog/tendy-companion/design-system-2026-10-07/build-index.py
```

Regeneration invalidates the visual-review status until the new rendering is
checked. The actual generated/approved source PNGs remain intact; nine superseded page
concepts are preserved in [visual history](../visual-history/README.md). Icons come
from the existing Lucide library (license in `assets/`); fonts are the vendored
Geist/Caveat; the QR encodes a deliberately non-credential design-only payload.

Asset exporters in `assets/` resolve the existing repository dependencies by
package name. Pre-exported icons/QR and embedded fonts make viewing independent
of dependencies; regeneration requires the repository's existing runtime/assets.

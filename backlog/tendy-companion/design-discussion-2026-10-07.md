# Tendy design discussion and decisions

Updated: 2026-10-07
State: approved visual direction; local component canvases for review

This is the durable discussion record for the station/board and Tendy visual
work. It routes the earlier debate, generated references, approved design
rules and new NIGHT integration without turning visual approval into an
implementation or release claim.

## How the direction changed

| Human direction | Result retained in the backlog |
| --- | --- |
| Step back and prototype “Boards are the UI of the Station”; question drawing, pan/zoom and toolbar applicability | Preserve direct authored UI controls and separate them from board arrangement/drawing. The station/board interaction remains a prototype gate; there is no universal new toolbar decision. |
| Persistent bottom-right Tendy, with a large leaf holding the station | Explored as the extreme metaphor, using canonical cream/sprout/purple identity. [Historical images](visual-history/README.md) preserve it. |
| Astra medium defends the metaphor; another agent starts with current usability; output must be visual versions | [Adversarial debate](leaf-convergence-2026-10-06.md) records both positions, withdrawn proposals and subsequent images. |
| “still too strong on the metaphor” | Restore ordinary rectangular station UI. A full-page leaf, fan navigation and universal reserved companion band are superseded. |
| Remove Talk to Tendy; character click works like Mini; Tendy replaces bottom-right notices | [17-frame behavior guide](notification-states/README.md) covers launch, composing, notices, failure, dismissal and minimized continuity. |
| Leaf can be stronger in the small notice/composer; Quiet/Attentive/Working looked the same | [Local leaf alternatives](notification-states/local-leaf/README.md) give genuinely distinct seated, leaning, side-facing and presenting silhouettes. |
| Remove the pointy corner; blue too crisp/out of place; otherwise keep it | Select rounded, nearly-white Leaf Tray, faint sage edge, short hand connection and soft lavender/dark-plum controls. |
| Add backlog colors and sizes, followed by “love it!” | Approved Today sage, Workers lavender, PR ochre, Backlog rose; inherited companion canonical purple; starting marker heights 32/24/16px. |
| Translate every station and tend/ui component; canvases only; HTML in this repo, one or many files | [Local HTML design system](design-system-2026-10-07/README.md): eight stations, 96 public visual families, shared states and platform exceptions. No application redesign committed as source code. |
| Consider NIGHT on latest main and commit designs/discussion/specs | [NIGHT integration](night-integration-2026-10-07.md), pinned source receipt, new Last night board and connected Today/Workers states. These are proposed follow-through, not newly approved runtime behavior. |

## Visual and interaction rules that are settled

- Warm near-white surfaces, readable dark ink, fine separators, modest rounding
  and quiet controls. Geist carries ordinary human/agent text; Caveat remains
  the wordmark voice. Native controls, terminal ANSI/metrics, code, vendor
  marks, QR quiet zones and authored board data colors retain their meaning.
- Ordinary station content and navigation retain useful rectangular space.
  The leaf is local to Tendy's compact notice/composer and cannot clip controls.
  Canvas specimen borders organize the design review; they do not require a
  nested product card around every component.
- Tendy stays bottom right unless explicitly minimized. Clicking the character
  opens its existing exact conversation; no persistent Talk button. Opening
  creates no new persona or send, and never merges separate instance histories.
- 32px inherited companion, 24px station instance and 16px tender are starting
  marker heights, with separately usable targets. Ordinary worker/subagent rows
  keep program/neutral marks unless explicit source facts establish tending.
- Context hues orient the person; they do not encode permission, ownership,
  coverage, success or changing status. A Day-owned double can have a Workers
  subject. Cream bodies and green sprouts stay fixed; inherited Tendy's scarf
  remains canonical purple.
- Quiet sits low, Attentive leans forward with both hands extended, Working
  faces sideways with a neutral note, Presenting extends an arm toward work.
  Readable status is authoritative. Production mouthless asset cleanup and
  animation validation are still separate work.
- Bottom-right station notices move into the small companion presentation.
  The generic bottom-center Toast family remains distinct. Open follows the
  exact source; Clear dismisses only the local announcement. No durable inbox
  or notification history is inferred from mockup counts.
- Notices preserve draft, recipient, focus and input anchor. Minimize changes
  visual presence only; it is separate from Pause and never auto-restores for
  another notice. Persistent Pause suppresses activation until explicit Resume
  under the accepted tending contract.

## What the HTML review establishes

The initial 21 boards contained 115 sections and 354 specimens. Actual browser
rendering, source inventory, Astra UI review and independent semantic review
found and closed layout and authority-label defects. NIGHT adds a dedicated
board and connected station variants; the manifest records the current totals.

The original POC and later runnable experiment are simulations. The new
canvases are standalone static component specimens, with only the index's
local pan/zoom/filter/search interaction. Designs do not execute actions,
enrollment, granting or agent work. A rendered phone specimen is not native
phone gesture/keyboard proof. Source tokens shown here are proposed production
mappings, even where the broad palette itself is approved.

The component review did not settle a universal station drawing, toolbar, pan
or zoom model. Ordinary forms remain direct and readable. Board arrangement
and authored drawing can expose relevant tools deliberately, but that
interaction needs a runnable prototype before dependent production host
changes. Index pan/zoom is a design-canvas viewing tool, not that product decision.

## NIGHT follow-through

The new source review requires distinct lifecycle, outcome, tending and
freshness. It rejects “15 done,” green settled as completed work, unreadable
feed as an empty roster, readiness as user approval and draft count as proof
the double handoff ran. A double already impersonates Brian under scoped
authority; no second reviewer definition is needed.

The proposed result ledger is openable before the morning narrative. Historical
prose WAIT is labelled separately from proposed structured questions, and
worker-reported tests separately from independent PR reads. The notice remains
small and cannot overwrite the Today conversation. Full requirements and
existing NIGHT-01–12 owners are in the integration note.

## Next review questions, without a new approval checkpoint

Remaining product work includes the actual station/board interaction, native
mobile host/editing, production theme/contrast and enlargement, exact marker
targets and usable hit areas, source/draft continuity and bounded tending
policy. NIGHT-07 grouping and NIGHT-11 dependency capture retain their own
triage questions. No unanswered item prevents committing these local designs.

Brian's latest request remains **designs and backlog only**. Preserve the
existing candidate application WIP, the TENDY-05/06 draft PRs and their separate
phase gates. Further application changes, merging or installing are not a
consequence of approving the color-and-size study.

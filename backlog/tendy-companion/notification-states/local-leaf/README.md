# A local leaf for Tendy, with distinct reactions

October 6, 2026. Latest visual iteration after Brian annotated the state guide.
These are generated component mockups, not an implemented interface or sprite
animation asset pack.

## Selected direction and narrow refinement

Brian selected the exact **Leaf Tray** image: remove the pointed upper-left
corner, keep the rest, and soften the out-of-place, overly crisp blue. The
revised target rounds that corner and removes its veins. Open and Send now use
muted lavender with dark-plum labels/icons; Clear remains secondary. This is a
local companion treatment, not a global Tend palette change.

![Selected rounded Leaf Tray with softened controls](04-refined-leaf-tray.png)

The layout, complete source/recipient/draft, stem-to-hand connection and four
accepted reaction silhouettes remain. Astra inspected the actual refined image
and confirmed the targeted edit. A blue caret remains a small generated-image
detail to normalize when implementing the companion. No new alternative or
pose redesign is needed. This selection does not authorize merging phase PRs.

## Human feedback

Brian circled the small notice/composer area and suggested using the leaf
metaphor more strongly there because it is smaller. He also circled Quiet,
Attentive and Working: **"All these look the same :)"**. This supersedes the
earlier review's conclusion that very small posture differences were sufficient.

The response keeps the main station ordinary and explores the leaf only as the
small companion surface. Reactions now differ through the whole-body silhouette,
with both enlarged poses and small thumbnail checks.

## Latest displayed option order

This was the three-option mapping before Brian selected Leaf Tray with the
refinement above. State numbers 01–17 in the earlier walkthrough remain state
identifiers, not these option numbers. Use the exact refined target above for
the companion; do not reopen the older page/leaf alternatives.

1. **Held Leaf Bubble** — a broader, visibly held leaf around the notice and
   composer. This generation invented a Tendy-branded application background;
   that background is outside the requested scope and must not be implemented.
   The notice copy also clips and needs correcting if this direction is chosen.
2. **Leaf Tray** — a flatter, mostly white leaf with a compact notice above the
   ordinary rectangular composer. The character leans in with both hands.
3. **Folded Leaf Pocket** — a folded upper leaf edge around the notice, with the
   composer on its lower ledge. The character presents the notice with one arm.

![Held Leaf Bubble and distinct poses](01-leaf-bubble.png)

![Leaf Tray and distinct poses](02-leaf-tray.png)

![Folded Leaf Pocket and distinct poses](03-leaf-pocket.png)

## Interaction carried forward

- Clicking Tendy opens the composer. The Talk button stays removed.
- The stronger leaf belongs only to the compact notice/composer region. It
  grows from Tendy's hand; station content and navigation keep normal geometry.
- The inner content remains a predictable rectangle. Curves and folds cannot
  clip text, inputs, Send, Open, Clear, Close or Minimize.
- Source-labelled notices and the actual conversation recipient remain
  distinct. The sample conversation is Today assistant; its draft stays attached
  to it even when another station has a notice.
- Open navigates to the source; Clear removes the announcement, without
  answering the underlying question. Closing the composer and minimizing
  presence have their own controls.
- A notice arrives above the fixed composer; it must not move the input, steal
  focus, overwrite a draft or retarget it.
- The Pause example names a single assignment. Tendy can still converse; a
  source notice never means every helper is paused.

The example `Workers · build-1` is copied from the previous state guide. Actual
policy issuer and subject identity must come from explicit facts during
implementation; the artwork supplies no new authority or source projection.

## Distinct pose targets

| Family | Whole-body difference |
| --- | --- |
| Quiet | Seated low, feet forward, hands resting on knees |
| Attentive | Standing with a pronounced forward lean, staggered feet and both arms reaching toward the composer |
| Working | Side/back orientation, lowered head and both hands examining a neutral note |
| Presenting | Upright with one arm extended diagonally toward the notice |

All retain the cream seed body, paired sage sprout, purple cloth scarf, charcoal
eyes and mouthless face. The note in Working is a visual metaphor, not evidence
of a read, write or external effect. Poses never assert success, approval or
permissions. Reduced motion can use the same static poses and readable text.

## Scope and review

The sources supplied to ImageGen included Brian's actual annotation and the
unannotated state sheet through recent conversation images. The subsequent
calls also received earlier variants to keep the improved character poses
consistent. Each alternative was an independent generation, displayed once.

An Astra medium-effort visual reviewer and a separate adversarial reviewer
reviewed the directions. Sitting, leaning, side-facing work and presenting now
read distinctly at thumbnail size. Both favor Leaf Tray as the clearest compact
component; the pocket adds more height and visual weight. Some generated faces
have a faint mouth-like mark; clean this up to the canonical mouthless face when
producing individual assets. The enlarged crops still need an on-page scale
check after selection. These are visual observations, not browser,
accessibility, physical-device or animation verification. The crops enlarge
the local component for inspection; their pixel sizes are not production
dimensions. Long text, multiple notices, phone keyboards and actual target sizes
still need prototype checks after a direction is selected.

Three copied PNGs and [manifest](manifest.json) preserve the final images and
hashes; the original generations remain intact. No application source,
prototype code, runtime state, PR, merge or installation changed. No option
has been built or integrated. The refined Leaf Tray is now the selected visual
target.

## Color and size addition

Brian asked to add the backlog's colors and other sizes. The
[accepted decisions](../../session-tending-decisions-2026-10-06.md#confirmed-visual-direction)
specify the **32px inherited companion, 24px station instance and 16px session
tender** as starting visual sizes, with independently usable hit targets.
Brian approved this color-and-size study with **"love it!"** after being asked
whether the palette felt right. The named palette and visual separation of
context versus status are now the implementation direction. Exact token values
and real theme/accessibility behavior remain to verify.

![Selected tray with proposed colors, size targets and distinct reactions](05-color-size-study.png)

The approved study uses muted **sage for Today, lavender for Workers, ochre for
Pull Requests and rose for Backlog**. Color appears on scarves and small source/context
marks, with cream bodies and green sprouts fixed. The inherited companion keeps
its canonical purple scarf. A foreign notice does not recolor its whole leaf,
composer or current avatar. Open/Send retain the selected soft lavender styling.
The previous blue caret is now plum.

The example shows a lavender Workers subject accent and a separate sage Today
recipient cue. `Paused` remains a neutral dot plus readable text. Color denotes
context association, not permission or a claim about who owns a tending helper:
existing Day-owned helpers may tend a subject in Workers. Actual issuer,
instance owner and subject must stay explicit in implementation.

The palette examples are enlarged to inspect color. The size row illustrates
32/24/16 targets and separate 44px hit-area targets; ImageGen did not produce
pixel-accurate outlines. Those labels are design targets, not measured native
controls. The larger upper companion view is explicitly labelled as enlarged.
Four distinct reaction silhouettes remain separate from the color study.

Both reviewers inspected the actual output and found the source, recipient,
status and size hierarchy distinguishable. Brian approved the visual result.
Theme contrast, monochrome legibility, production tokens and native
target/focus behavior remain validation work. The graphic still says
"Proposed source accents" because it was generated before that approval;
this record captures the later decision without regenerating the same image.
This is a single addition to the selected design, not a new set of layout
alternatives or a production implementation.

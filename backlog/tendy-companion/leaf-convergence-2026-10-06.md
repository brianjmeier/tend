# Tendy and the station leaf — adversarial design convergence

October 6, 2026. Historical debate; the selected rounded local Leaf Tray and approved colors below supersede the page-scale alternatives. Conceptual review of the supplied concepts and neutral Tend
screens. These are prototype recommendations, not approved production changes
or measured usability results.

## Initial human direction — historical

Brian wants Tendy at the bottom right unless deliberately minimized, facing
the board he presents. A large leaf coming from him contains the station UI.
The prior images represent an extreme of this metaphor: a useful starting
point, but too flashy and insufficiently usable. Brian requested one Astra
agent at medium effort to defend it and another adversarial agent starting
from the current interface's practical usability.

This reopens the station/board interaction model. It supersedes the narrower
question of whether a phone opens a scaled board overview or a full-size view.
It does not select one of the three prior images for implementation.

## Participants and evidence

- `/root/astra_leaf_defender`: Astra at medium reasoning, advocate for the
  literal leaf and the relationship between Tendy and the work.
- `/root/policy_review`: adversarial usability reviewer, starting from the
  neutral Tend interface. The two agents exchanged rebuttals directly.
- `/root`: mediator, including challenges to reserved corner space, minimizing
  causing content reflow, source UI availability and conversation identity.

Both reviewers inspected the three generated concepts in
`/Users/brianmeier/.codex/generated_images/01a112c1-9e76-7181-952c-e8492ff73f44/`:

- [01-unfurled-leaf.png](visual-history/01-unfurled-leaf.png): Unfurled Leaf.
- [02-leaf-fan.png](visual-history/02-leaf-fan.png): Leaf Fan.
- [03-leaf-stage.png](visual-history/03-leaf-stage.png): Leaf Stage.

Neutral references were [Day](../ui-audit-2026-10-04/report/screenshots/067-001-day-main.jpg)
and [Pull Requests](../ui-audit-2026-10-04/report/screenshots/067-111-pr-desk-review-ready.jpg).
These earlier screenshots are comparison references, not fresh runtime audit
evidence. The reviewers read the rebuild plan. No live browser flow, assistive
technology, performance or task completion study ran in this review.

## Strongest positions

The advocate argues that Tendy holding the work establishes a visible shared
attention point. The station surface should read as a leaf with a tip and a
stem meeting his hand, even after the illustration is reduced. A generic
rectangle with an unrelated mascot loses Brian's idea. A broad, flat working
field can remain rectangular while the leaf contour extends outside it.

The critic argues that a leaf silhouette must not determine reading width,
clip controls, impose canvas gestures on forms or replace useful navigation.
A full-width decorative footer also consumes real content space even when it
solves a corner obstruction. Improvements to reading width and adjacent
actions do not require the metaphor.

Both see defects in the neutral references: Goal text and editing controls sit
far apart; PR reasoning is truncated despite substantial empty space; sidebar
labels are dense and small. Those are independent opportunities. Neither
reviewer claims that leaf styling itself makes the tasks faster.

## Shared prototype brief

| Surface or behavior | Converged recommendation |
| --- | --- |
| Station surface | Flat, nearly neutral leaf, with a restrained tip/edge and a visible stem meeting Tendy. Keep authored content in predictable rectangular bounds. The whole silhouette need not fit in the viewport. |
| Character | Small Tendy at bottom right, facing the work. Preserve the actual cream body, sage sprout and purple scarf. No bouncing, particles, glow or gaze following the cursor. Exact size remains a prototype question. |
| Navigation | Familiar station/desk/session hierarchy, search, keyboard paths and truthful errors/counts. Improve legibility. Discard the fan of station leaves and the five-item simplification. |
| Ordinary use | Direct source actions, selectable text, normal scrolling and native form editing. Keep actions near their subjects. No model call required for ordinary controls. |
| Dense content | Full-width authored tables, evidence, diffs and logs. No curved clipping, corner notch or shrinking text to fit a leaf. |
| Drawing and layout | Deliberate drawing/arrangement interaction when the authored surface supports it. Show relevant tools then. Ordinary forms and lists do not globally pan or zoom. The shell leaf and Tendy stay stationary. |
| Conversation | Explicit opening and visible actual recipient. A dock reflows available space instead of covering controls; phone conversation can use a full-height view with a return path. Station navigation never silently retargets or sends a draft. |
| Minimize | Visual choice only: hide Tendy and expose Restore. Keep work open, content bounds stable, scroll/focus/drafts intact. It never means Pause, archive, end tending or change recipient. No automatic resurrection for alerts. |
| Unavailable chat | Station content and actions remain operable. Conversation reports its own availability. The leaf does not disappear, fade or stall because the agent is unavailable. |
| Phone and text enlargement | Reflow the authored content at readable sizes. Keep actions reachable with the keyboard open. Use a smaller companion and thin perimeter; never shrink the desktop board to honor the metaphor. |

One recognizable presenter does not merge station or session ownership,
transcripts, boards, histories, permissions or tending agreements. Core still
does not understand Goals, PRs or another station's workflow. Presentation
experiments must not rewrite persisted geometry when the viewport changes.

## Remaining disagreement and next comparison

The advocate initially proposed a 64–72px footer, then withdrew it after the
critic showed the cost at a smaller desktop size. Automatic space reclamation
on Minimize was also withdrawn because it changes authored layout.

The remaining question is whether continuous presence earns a dedicated
40–48px band. These numbers are design proposals, not measured dimensions or
an accepted specification.

- **Existing chrome treatment:** fit a smaller Tendy and stem into available
  app chrome/padding; preserve content area. This is the critic's preference.
- **Slim band treatment:** reserve a small, stable band for Tendy; retain a
  rectangular content area above. The advocate defends the explicit space
  cost. Do not invent status controls to disguise decoration as functionality.

Both accept comparing these as prototype candidates. Neither accepts making
the band a universal production requirement now. The shared direction is
settled enough for that comparison; no blocking human choice emerged in this
round. Terminal take-over needs separate inspection: keep presence truthful,
honor explicit minimize and avoid covering terminal cells or scrollbars.

Use identical content, fonts and window sizes for each treatment. Compare
desktop, narrow desktop, phone, 200% text and a reduced viewport with a keyboard.
Exercise a long Goal edit and validation refusal, dense PR evidence review,
station switching with an unsent draft, two explicitly different conversation
recipients, minimizing/restoring and model unavailability. Test the optional
draw mode separately. Keep source updates independent of layout/draft state.

Reject occluded actions, decorative zoom requirements, accidental canvas
gestures during editing, recipient confusion, reduced evidence access or worse
task outcomes attributable to the decoration. Also check that people recognize
the remaining leaf/Tendy relationship without explanation. If recognition
requires giant padding or illustration again, the treatment has failed.

## Debate round work performed

Two design reviewers inspected five references and exchanged adversarial
positions. This note and the handoff were updated. No application source,
prototype code, runtime state, generated image, PR, merge or installation was
changed. Existing implementation WIP and phase PRs remain preserved.

## Visual delivery after the debate

Brian clarified that the debate's output must be new visual versions. Three
independent ImageGen designs were generated using the canonical Tendy PNG,
neutral Day screenshot and original Unfurled Leaf concept as actual attached
references. Current date anchor: Tuesday October 6, 2026. All three show the
same direct Goal editing task with Goals, Needs you and Agenda content.

The first post-debate selection mapping (superseded below) was the order
displayed in chat:

1. **Cropped Working Leaf** — [04-cropped-working-leaf.png](visual-history/04-cropped-working-leaf.png).
2. **Held Working Sheet** — [05-held-working-sheet.png](visual-history/05-held-working-sheet.png).
3. **Shared Leaf and Conversation** — [06-shared-leaf-conversation.png](visual-history/06-shared-leaf-conversation.png).

This mapping replaces the earlier extreme concept set for numeric selection.
No image has been selected for implementation.

Visual review: the new designs reduce illustrative texture and elevation and
show actual input/Save/Cancel controls. The second and third place navigation
outside the station leaf. The second retains the clearest physical hand/leaf
connection; the third explores an open conversation dock with an explicit
Today assistant recipient and unsent draft. Its leaf edge passes beneath the
dock instead of through the composer.

Remaining visible limits: the first encloses global navigation in the leaf;
characters are still larger than the proposed miniature slot and face the
viewer more than the work; the second retains distant Edit placement; the
third's long lower outline reads more like a string and reserves empty space
under chat. Its generated `Owned by dev-brian` label confuses a machine with
station ownership and must be corrected in a selected revision. The proposed
40–48px band and 56–64px character targets were not
achieved faithfully by the image generator. Do not claim measured usable area,
exact density or verified interaction from these images. A selected revision
should tighten these points before prototype implementation.

The original generated files remain intact. No application source, prototype
code, runtime state, PR, merge or installation changed in this visual round.

## Reduced metaphor round — historical visual set

Brian's next feedback: **"still too strong on the metaphor"**. This supersedes
the reviewers' earlier literal-leaf minimum and their perimeter/band proposals.
The next images remove the enclosing leaf entirely. Normal rectangular station
UI gets the working area; a small bottom-right Tendy and his posture carry the
relationship. No enclosing contour, curved content boundary, green surface
tint, decorative sheet or dedicated companion band remains.

Three independent ImageGen results used the actual neutral Day screenshot and
canonical Tendy PNG as attached references. The earlier illustrated leaf was
deliberately omitted as a reference to reduce its influence. Date anchor:
Tuesday October 6, 2026. The same Goal edit, Needs you question and three Agenda
subjects remain the comparison content.

**Selection order for that historical round**, matching the images displayed
in chat:

1. **Companion Corner** — [07-companion-corner.png](visual-history/07-companion-corner.png).
2. **Quiet Desk** — [08-quiet-desk.png](visual-history/08-quiet-desk.png).
3. **Conversation Sidecar** — [09-conversation-sidecar.png](visual-history/09-conversation-sidecar.png).

The first uses an ordinary single-column station page. The second puts Goals
and Agenda alongside one supporting Needs you question. The third reflows the
station beside an open conversation with an explicit Today assistant recipient,
source reference and unsent draft. Save remains outside conversation in all
three. This mapping supersedes both older leaf sets. Superseded by the subsequently selected local Leaf Tray.

Visual review finds the metaphor materially reduced: ordinary app geometry
dominates, the companion is local, direct editing stays visible and the normal
Goal's Edit is now adjacent to its subject. Remaining polish includes the
character's forward gaze and size exceeding the proposed 32–40px miniature.
The first repeats Today in topbar and page heading; the second reserves a full
support column for one question and adds an unrequested empty circle before a
Goal; the third invents Agenda metadata and a circle before its question.
Completion-like controls require actual owner actions before adoption. Generated
session labels/statuses, changed logos and extra metadata are fictional UI
content, not established station behavior or new implementation requirements.
No measured usability or exact size claim.

Original generated files and implementation WIP remain intact. No application
source, prototype code, runtime state, PR, merge or installation changed.

## Click-to-compose and notification state direction

The next human correction removes the separate Talk to Tendy button: clicking
the character opens a compact composer, like the supplied Mini screenshot.
Tendy replaces the current bottom-right notification presentation. The
[state guide](notification-states/README.md) contains 17 design frames, four
illustrated reaction families and a revised full-page resting view. These are
behavioral states, not a new numbered set of layout alternatives. Source-labelled
notices and exact conversation ownership remain explicit; no runtime implementation
or durable notification-history claim follows from the pictures.

## Local leaf and more distinct poses

Brian's latest annotation suggests returning the leaf metaphor to the small
notice/composer region, while keeping station UI ordinary. He also rejects the
earlier similar pose key. The [new local component alternatives](notification-states/local-leaf/README.md)
show a held bubble, a flatter tray and a folded pocket, each with clearly
different seated, leaning, side-facing work and presenting poses. This is the
latest numbered alternative set. Its component scope does not revive the
discarded full-page leaf or invent notification authority.

Brian subsequently selected the exact Leaf Tray reference and requested only
two refinements: remove the pointed upper-left tip and soften its crisp electric
blue. The [selected target](notification-states/local-leaf/README.md#selected-direction-and-narrow-refinement)
now uses a rounded corner and muted lavender controls with dark-plum labels.
The other layout and four distinct poses remain accepted. No runtime or phase
merge follows from this visual selection.

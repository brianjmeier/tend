# Tendy: click to compose and present notifications

October 6, 2026. **17 generated design frames, four illustrated pose families
and a full-page resting view.** These are visual mockups, not runtime captures,
tested interactions or finished animation sprites.

**Latest refinement:** Brian suggested putting more leaf metaphor around the
small companion notice/composer and rejected the similar reaction poses. See
[the three local-leaf alternatives and new silhouettes](local-leaf/README.md).
The earlier 17-frame guide below remains useful for behavior coverage; its
original pose key is superseded by the newer seated/leaning/profile/presenting
art direction.
Brian subsequently selected Leaf Tray with a rounded upper-left corner and
muted lavender controls. The [refined target](local-leaf/README.md#selected-direction-and-narrow-refinement)
preserves the other layout and pose decisions; the prior three alternatives
are historical.
The latest [color and size study](local-leaf/README.md#color-and-size-addition)
adds the backlog's 32/24/16 starting hierarchy and proposed muted source accents
to that same selected tray. Brian subsequently approved the palette with
**"love it!"**. Illustrated dimensions remain targets, not measured controls;
production contrast and interaction checks remain required.

## Latest human decisions

- Remove the separate **Talk to Tendy** button. Clicking the character opens a
  compact composer, like Brian's supplied Mini screenshot.
- Tendy replaces the current bottom-right notification presentation.
- Keep the station interface ordinary and rectangular; the earlier enclosing
  leaf metaphor was rejected as too strong.
- Preserve the continuing assistant and its conversation. Opening the composer
  sends nothing and creates no replacement persona.

The full-page context uses the restrained Companion Corner layout as a working
example. This does not select a universal station layout or authorize a merge.

## Final visual set

### Resting view

The Talk button is gone. Tendy and the separate minimize control remain.

![Full-page resting Tendy, with no Talk button](images/00-resting-full.png)

### 01–04: character as launcher

Idle, hover/keyboard focus, click opens the composer, then an unsent draft.
The recipient is visible; Close and Minimize have separate meanings.

![Frames 01 through 04: click to compose](images/01-click-compose.png)

### 05–08: activity and outcomes

Frame 05 follows an explicitly accepted Send. Generic Running status alone
cannot invent the illustrated agent narration. Frame 06 is a confirmed authored
information notice; its hairline means notice expiry, not task progress. Frame
07 needs a decision and has no expiry. Frame 08 is a known local attachment
refusal, with the exact four-image limit and draft retained.

![Frames 05 through 08: accepted send, result, decision and refusal](images/02-activity-outcomes.png)

### 09–12: notices while work continues

Chat unavailable, several current notices, a notice arriving while composing,
and minimized presence with a current-notice count. A notice cannot replace a
draft, change its recipient, move its input or steal keyboard focus. Minimized
presence does not automatically reappear when a notice arrives.

![Frames 09 through 12: unavailable, queue, composing and minimized](images/03-notices-continuity.png)

### 13–17: control and continuity

Scoped tending Pause is proposed and names one assignment; it does not stop the
worker or pause every instance. Unknown send outcome gets a check of the
original intent, without blind Retry. Reduced motion keeps the same information
and actions. Open navigates to the notice's source, while the Today conversation
and its unsent draft remain. Clear removes the local announcement; the question
still visibly awaits its decision.

The four pose families are Quiet, Attentive, Working and Presenting. Tendy's
cream body, sage sprout, purple scarf and mouthless face remain canonical. Text
and explicit sources carry meaning; a pose never proves progress or success.

![Frames 13 through 17 and the four reaction families](images/04-control-reactions.png)

## Existing behavior and proposed changes

The read-only code review found two authored bottom-right notice categories:
`info` and `needs`. Information fades after 15 seconds; needs persists. Existing
Open routes to the station or exact session; Clear dismisses only the local
announcement. See [Shell](../../../packages/renderer/src/shell/Shell.tsx)
and [notice tracking](../../../packages/renderer/src/shell/station-notices.ts).
Current tracking remembers source notice IDs; it is not a durable inbox/history.

The current four-second bottom-center Toast surface is separate; it has info,
warning and error tones. Chat/refusal reactions here illustrate the companion
interaction but do not silently authorize migrating every Toast or replacing
local form validation and persistent connection banners. See
[Toast](../../../packages/kit/src/overlays.tsx) and
[session failures](../../../packages/renderer/src/sessions/SessionSurface.tsx).

Current notice timers pause on mouse hover, not keyboard focus. The proposed
replacement should also protect reading and focus during keyboard interaction.
Native hit targets, reduced motion, assistive announcements and retention need
actual prototype/runtime tests. Counts in these images mean current notices,
not verified unread mail or a new history feature.

Tendy may introduce a notice visually. The source remains the owning station,
actual agent or Tend machinery. Opening or clearing a notice grants no powers,
sends no message and performs no workflow action. A presentation change cannot
merge owners, transcripts, boards, grants or tending assignments.

## Review and remaining polish

An Astra medium-effort visual reviewer and a separate adversarial source/UX
reviewer inspected the supplied Mini reference, canonical character and generated
frames. Corrections made in the final files: accepted Send before Working;
specific attachment refusal without Retry; labelled information expiry; one
Clear action on the incoming notice; actual source view after Open; source still
unanswered after Clear. Their final review found no conceptual handoff blocker.

Remaining limits: disabled-Send tooltips in 09/14 point near Close rather than
the Send control; implementation must anchor them correctly and retain visible
reasons. The expiry indicator needs clear accessible meaning. `Workers · build-1`
identifies a subject; the actual policy issuer must also be explicit. The close-up
sheets enlarge the companion relative to the full-page context. Exact size,
focus retention, mobile keyboard behavior and animation are unverified.

## Files and verification

- [Supplied Mini reference](references/mini-click-composer.png) is preserved locally.
- [Manifest](manifest.json) records final image provenance, sizes and hashes.
- The original generated images remain intact; only the latest corrected sheets
  appear in this guide.
- Work in this round: reference copy, generated images, this guide, manifest and
  handoff. No application source, prototype code, runtime state, PR, merge,
  installation or daily-driver configuration changed.
- Verification: direct inspection of all final images, two subagent reviews,
  source inspection of current notices, Markdown/file integrity checks. No
  browser interaction or native-device verification ran.

# Source refresh and action visibility review

Rebased to origin/main bf5c9fe6 (alpha.26); zero commits ahead/behind. The old detached commit was already upstream and Git skipped it. No production changes made in this task.

## Updated design reference

- Recompiled the current kit CSS for all five specimen categories.
- Re-rendered 35 existing component specimen pairs in place: controls, navigation, rows, conversation, feedback and authoring components. Six broad pages retained; archive assets remain historical.
- Corrected the font documentation and review: agent lines now use Geist; Caveat is reserved for the wordmark.
- Source-rendered context baselines and proposed comparisons refreshed. Profile source was unchanged and its P6 proposal was preserved.
- Added PR lanes as an internal example tab alongside Personal PRs, using the current projection and invented fixtures. Existing P1–P6 proposals remain separate from the baseline.

## What still needs dedicated design coverage

The refreshed existing fixtures do not exercise every newly merged state. Add focused states within these categories for Workers inline answer forms and their pending/error states; monitor chips and retained-clone recovery/deletion; grouped session menus; PR stack folds, pending/relaunch/review instructions, authentication and failure; drag/drop folders and the resized sidebar; the session workers deck. These need live interaction fixtures to verify behavior. Do not claim that static SSR exercises them.

## Action visibility judgment

1. Workers at rest: the current source already shows More; Done rows also show Archive. Rename and Open beside remain hover/focus actions. Persistent compact Open beside is preferable on wide desktop rows. Rename is lower frequency and can live in More.
2. PR lanes at rest: Review, Answer, Stop and Auto merge are already visible when relevant. Supplementary actions such as Mute remain on hover. Keep the next action visible; a persistent quiet More menu is a better place for secondary actions than an extra hidden cluster.
3. Layout: PressTrack overlays the hidden cluster to the left of the lead action. An always-visible proposal must put actions in normal layout flow and reserve their width, otherwise it can obscure facts. Preserve compact control sizing and edge clearance. At narrow widths use one visible menu trigger.

No action-visibility behavior was changed as part of this review. A useful follow-up comparison would show persistent compact utility actions versus primary action plus More, at wide and narrow pane widths.

Evidence: current Design browser previews plus current source in packages/kit/src/rows.tsx and the authored Workers/PR views. Native callbacks are absent in the static Design reference; keyboard, menu dismissal and touch behavior were not verified here.

Verification: source render and CSS compilation succeeded; 28 token/design-system tests passed, 369 assertions; Workers and PR lanes previews have no horizontal overflow; PR lane content fits the 1900px frame. P6 retains its separate layout.

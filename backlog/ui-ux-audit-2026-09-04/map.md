# Tend desktop + iOS + Android UX research map

Status: Capture blocked — Mac locked. Research and emulator installation complete; visual audit incomplete.

## Notes

Requested scope: use the current Tend desktop app and native iOS/Android emulators, research improvement opportunities, and map them without implementation. This document contains candidate investigations, not verified visual defects or implementation tickets.

### Installation evidence from this run

| Surface | Verification | Result |
| --- | --- | --- |
| Desktop | `/Applications/Tend.app/Contents/Info.plist` and installed CLI `tend health` | `0.0.1-alpha.2`; daemon `ready` |
| Checkout | HEAD `4cb75282`; Tauri/protocol version configuration | Current checkout is alpha.2; no remote release comparison performed |
| iOS | Built current source with `apps/mobile/build-ios-sim.sh`; installed with simctl; inspected bundle plist and installed container | iPhone 17 Pro, iOS 26.5, `0.0.1`, build `1098`, bundle `dev.michiadas.tend.mobile` |
| Android | Installed existing alpha.2 APK with `adb install -r`; queried package metadata | `tend-phone`, emulator-5554, `0.0.1`, versionCode `1098` |

Android artifact: `apps/mobile/dist/Tend-mobile-20260904-213012/Tend-mobile.apk`.
iOS simulator artifact: `native/tend-shell/gen/apple/build/arm64-sim/Tend.app`.
The mobile numeric version differs deliberately from the desktop prerelease string; build 1098 maps to alpha.2 in `docs/reviews/2026-09-04-unified-pairing.md`.

Computer Use obtained a desktop accessibility tree: Home, Inbox, three authored contexts, sessions, Archive, Settings and machine status are reachable in the tree. No valid screenshot was captured. The subsequent capture and later retry both returned “The Mac is locked and automatic unlock could not unlock it.” Neither a populated tree nor an installed package proves visual or interaction quality. Emulator Tend launch, rendering and pairing remain unverified.

### Candidate improvement map

Priority below means investigation order, not defect severity. Promote an item to a finding only after reproducing it and attaching current screenshots.

| ID / priority | Opportunity to investigate | Evidence and ownership | Suggested direction if confirmed | Proof needed |
| --- | --- | --- | --- | --- |
| UX01 / high | Small touch controls in session surfaces | Source lead: `packages/renderer/src/sessions/SessionSurface.tsx:869` uses a `h-1 w-9` transcript button; lines 1049 and 1060 use 18px removal buttons. Shared renderer. Actual hit areas and adjacent spacing unmeasured. | Preserve compact appearance but provide comfortably sized, separated interactive areas. | Open these states on both native mobile apps; measure effective hit areas; tap edges; verify focus and accessible names. Use Apple/Android guidance [1][2], with WCAG spacing exceptions evaluated separately [3]. |
| UX02 / high | Terminal and composer remain usable above the software keyboard | Research hypothesis. Shared session/terminal renderer and native mobile viewport adapters. | Keep cursor, active input and essential controls visible; preserve drafts and scroll position on resize, rotation and return. | Portrait/landscape on iOS and Android, keyboard show/hide, multiline draft, terminal cursor, escape/control-key access. Android edge-to-edge behavior makes native testing necessary [4]. |
| UX03 / high | Pairing auto-submit and recovery are understandable | Current source has one code field plus Scan. Existing documentation describes auto-submit, draft-preserving cancel and bounded reconnect; this run has not exercised them. Bootstrap, PairingScreen and native scanner adapters. | Clear pending/error/retry feedback, retained input, and an obvious manual route after camera failure. Do not assume auto-submit itself must be replaced. | Empty/partial/complete/invalid/expired code, paste, Enter retry, Scan→Cancel, camera denial; confirm no stale reconnect overrides explicit input. Input guidance [5], status feedback [6]. |
| UX04 / high | Home conveys a useful next step with existing work | Desktop AX tree showed populated sidebar but Stage exposed only Add a context and docs; visual state is unknown. `HomePage.tsx`, `Shell.tsx`. | If visibly empty, clarify current selection/loading/empty state and surface existing contexts appropriately. | Capture initial entry, explicit Home click and settled state; compare 0/1/many contexts with isolated fixtures. Do not classify a rendering failure from AX alone. Empty-state research [7]. |
| UX05 / medium | Dense navigation keeps sessions identifiable | AX includes long titles, repeated status/time text and a “+ 4 more” entry. `Sidebar.tsx`, sidebar/palette models; context-provided titles stay authored. | Preserve distinguishing title text, reveal full labels on focus/open, make overflow/search discoverable, and preserve location when returning. | Desktop minimum width, phone navigation and tablet; locate a specific session, expand overflow, return; record taps and lost context. |
| UX06 / medium | Process, authored activity and connection status are distinguishable | AX exposes “resting,” “settled,” “needs you,” and time values. These can represent different facts; no evidence they should be collapsed. Core process/connection UI plus authored context presentation. | Give process availability and authored workflow progress clear, separate presentation; expose stale/disconnected state and recovery without overwriting authored meaning. | Follow the same session through list/detail and reconnect. Verify text alternatives, timestamps and update feedback [6]. |
| UX07 / medium | Keyboard and assistive navigation survive panels and dialogs | Research hypothesis. Shared shell, menus, board controls, archive and session panes. | Predictable focus entry/return, visible focus and keyboard alternatives to drag; accessible names for icon controls. | Keyboard-only desktop path, dialogs and takeover return; VoiceOver/TalkBack follow-up. Check focused elements against overlays [8]. Screenshots alone cannot prove accessibility. |
| UX08 / medium | Visual hierarchy and type scale hold across platforms | Geist/Caveat authorship convention and shared light/dark tokens are established design contracts. `packages/kit/src/design-system.css`, shared renderer; authored views own their interiors. | Retain the two voices; improve hierarchy/spacing only where actual reading or scanning fails. Keep important state readable at larger type sizes. | Light/dark, enlarged text, long titles, narrow phone and tablet layouts; measure contrast for rendered combinations. Existing token tests are supporting evidence, not a substitute for native inspection. |

## Decisions so far

- Desktop was already current with the checkout; no replacement was needed. Latest mobile build 1098 was installed on both existing emulators.
- No UI implementation, dependency installation, context configuration edit, session mutation, commit, push or publication was performed.
- The simulator build regenerated a tracked icon as a side effect; its original HEAD bytes were restored. Generated simulator outputs remain ignored.
- Preserve Tend's contract: core renders generic facts; PR/Worker semantics belong to authored contexts. Do not standardize authored workflow status into process state or add workflow-specific core paths.
- Consulted Claude Code with the `opus` alias, no tools, no MCP servers and no session persistence. Returned usage metadata identifies `claude-opus-5`. Its eight-check rubric informed this map; it saw no screenshots and supplied no visual findings.
- Consultant suggestions are hypotheses. In particular, cancel placement need not be identical across unlike interactions, truncation can be acceptable when full identity is available, and contrast/spacing exceptions require measurement.
- Moneta recall tooling was not exposed in this session. Product Design preflight found no saved user context.

## Research

Sources checked September 4, 2026. Recommendations above are applications of these sources to Tend, not claims that the sources evaluated Tend.

1. [Apple accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility): iOS/iPadOS default control size 44×44pt, minimum 28×28pt in the current table; spacing matters. Use 44pt as the comfortable design target, not an indiscriminate compliance verdict.
2. [Android accessibility](https://developer.android.com/guide/topics/ui/accessibility/views/apps-views): recommends a focusable touch area of at least 48×48dp.
3. [WCAG 2.2 target size](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html): 24×24 CSS-pixel minimum with defined exceptions, including spacing. CSS pixels, dp and pt are not interchangeable measurements.
4. [Android edge-to-edge](https://developer.android.com/develop/ui/views/layout/edge-to-edge): account for system insets on modern Android. Tend APK targets SDK 36, so native keyboard/cutout checks are material.
5. [Apple entering data](https://developer.apple.com/design/human-interface-guidelines/entering-data): reduce effort and input mistakes.
6. [NN/g visibility of system status](https://www.nngroup.com/articles/visibility-system-status/): timely, understandable feedback helps people interpret system behavior.
7. [NN/g empty states](https://www.nngroup.com/articles/empty-state-interface-design/): explain absence and the next useful action instead of leaving an ambiguous blank surface.
8. [WCAG focus not obscured](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum): authored overlays must not entirely hide the focused control.

## Fog / next capture pass

### Local-only constraint added during this run

Brian requires any audit sessions to run in a new local context, using Pi through this Codex subscription, with no devbox or work API use. All further interaction must use the isolated audit profile. Do not send prompts, attach sessions, or invoke actions on existing dev-brian contexts. Further Claude consultation stopped after this instruction.

- Created `/private/tmp/tend-ui-audit-local-20260904/contexts/local-ui-audit/tend.context.ts`, with `local({ terminal: zellij(), agent: pi(...) })`, user-invoked conversation/terminal actions, and no automatic spawning.
- Created `/private/tmp/tend-ui-audit-local-20260904/pi-audit.sh`. It clears inherited environment, explicitly selects `openai-codex/gpt-5.6-sol`, limits model cycling to that model, and disables tools, discovered extensions/skills/context files, templates, themes, telemetry and startup network operations. Model inference remains enabled.
- Private temporary Pi auth storage contains only the existing `openai-codex` OAuth record. Credentials are mode 0600 inside a mode-0700 directory, outside the repository. No work-provider credentials were copied. Global Pi defaults were not changed.
- Read-only account comparison confirmed Pi OAuth and this Codex app have the same ChatGPT account identifier; no identifiers or credentials were printed.
- Global Pi's active profile is the work API profile. Its subscription profile names `gpt-5.4`, which this subscription endpoint rejected. A tool-free request with `gpt-5.6-sol` succeeded and returned `Local Tend audit ready.` The isolated profile uses the verified model.
- Isolated daemon socket: `/private/tmp/tend-ui-audit-local-20260904/state/daemon.sock`. Installed alpha.2 daemon reports ready; its board contains exactly the new context, with declared/pinned machine `local`, no error frame, and no sessions yet. It has no devbox contexts.
- The installed desktop UI has not been switched to this profile; mobile emulators have not paired to it. Arrange the test UI connection after the Mac is unlocked. Do not change the daily-driver configuration to accomplish that.
- This is temporary audit setup, not an application UI implementation. Its credentials are ephemeral working material and must never be included in screenshots, consultant inputs, commits or shared artifacts.

Required user action: unlock the Mac. Both Computer Use attempts explicitly reported lock failure; do not work around the lock using alternate UI-control or screenshot tools.

1. Desktop entry and explicit Home — health unknown; capture and compare.
2. Context, Inbox, long session detail and return — health unknown; inspect hierarchy and navigation.
3. Settings/Connections and Archive — health unknown; inspect read-only affordances and recovery copy without deleting/revoking anything.
4. iPhone Simulator launch and pairing — installed, interaction unverified.
5. Android emulator launch and pairing — installed, interaction unverified.
6. Both mobile apps: native keyboard, session/terminal navigation, rotation and scanner cancellation — pending connection and access. Pairing may require a device-access approval at the point of granting credentials.
7. iPad-size native simulator follow-up — runtime/device exists; no installation or visual check performed in this run.

Use current captures saved alongside this map. Attach accepted screenshots in flow order and replace candidate statuses with observed Pass / Degraded / Fail and platform differences. Do not use old release screenshots as evidence. No full UI audit or accessibility-compliance claim is justified yet.

Verification performed: desktop version/health, successful iOS simulator build/install, Android install/package version, installed iOS bundle metadata, clean tracked application source after generated-icon restoration. No test suite run was needed for this documentation-only research pass.

*2026-09-23: there is no Inbox on main. The native surface was removed on 2026-09-13 (`0830cbb9`), and Brian removed the concept from the backlog. The Inbox references above are history; see [IR-01](../inbox-revisit/issues/01-a-place-for-what-needs-you.md).*

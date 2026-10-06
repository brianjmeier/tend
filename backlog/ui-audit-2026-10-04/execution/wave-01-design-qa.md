# Wave 01 design QA

Scope: VIA-25 request wrapping, VIA-21 finding navigation, VIA-20 port validation. Overall audit remains in progress.

## Evidence and comparison

Source visual truth: current-main isolated before images `evidence/before-via25-desktop.jpg`, `before-via21-desktop.jpg`, `before-via20-phone.jpg`, plus their matching phone/desktop pairs. Implementations use `after-` at the same paths/states. All six main before/after images were placed together in one comparison input. Desktop1440×1000 and phone390×844 CSS px equal saved screenshot pixel dimensions; no edited/density-normalized image was needed. Single station/desk layouts were restored. Focused target detail is readable directly: request card, finding rows, and the complete phone intake. DOM geometry and keyboard/durable evidence supplement those regions.

Expected context differences: fake session age/resting state; a later Markdown fixture below the request card; and a3000 fixture intent outcome behind the desktop70000 form. These are disclosed, not labelled as wave01 UI changes. Foreground values/request text/finding content match.

## Findings and fixes

No actionable P0/P1/P2 remains for this wave's changed behavior. Long request source is preserved while wrapping, native button rows keep the table columns and gain focus/activation, and the port reason sits under its field with16px phone alignment. The native finding control produces a modest row/section spacing difference; accepted for the accessible target without restructuring the table. Ticket-body overflow is VIA-26, still queued separately.

The initial runtime check caught stale Vite shared-kit transforms despite passing unit tests. An immutable fresh renderer graph now serves the actual kit prop implementation. Actual DOM proves `aria-invalid=true`, reason linkage and the field value. A private-owner replacement also exposed deterministic fixture IDs colliding with a preserved journal; production freshness enforcement stayed intact, and crypto IDs plus a real action across replacement now pass.

## Required fidelity surfaces

- Typography: supplied Geist remains loaded. Headings, request prose and compact metadata retain their hierarchy; long tokens now wrap naturally without truncating the underlying text.
- Spacing/layout: request card keeps its column bounds (desktop662px), increasing vertical height for complete text. Reply is reachable through ordinary focus/scroll on phone. Finding rows preserve the grid; port correction guidance shares the input gutter.
- Colors/tokens: existing surface/ink/amber/refusal-red treatments are reused. Text and semantic input state explain invalidity alongside color. No palette/contrast contract changed.
- Image/asset fidelity: existing wordmark, fonts and icon library are retained. No custom art or replacement image assets were introduced; this wave changes behavior/text flow.
- Copy/content: exact actual port range1024–65535, one business refusal, unaltered question text and finding identities. Fixture intent output explicitly says noSSH tunnel is created.

## Behavior and review

Source/test gate:76 tests passed, plus16 Retrospective tests after stronger nested-focus assertions; final gutter-only Tunnels verification4pass/58assertions. Independent Astra source review has no blocking findings (`wave-01-review.json`).

Actual renderer: Tab reached `[data-finding]` BUTTON, Enter opened first detail, Space opened second; no discussion started. Before request overflow measured2910px in662px; after exactly662px. Phone reply remained reachable, no answer submitted. Invalid70000 is disabled and described by its reason. Valid4321 reaches the deliberate business rejection and retains form/input. Valid3000 closes the acknowledged intake; `after-via20-durable.json` independently proves the recorded intent through the real private state document.

## Remaining limits

Trusted local station views and real owned daemon/RPC/state; provider/SSH services are explicitly doubled. No native keyboard, physical touch, sealed remote-frame or actualSSH outcome is claimed. Full audit coverage, other queued changes, final shared builds/types/design gates and Tendy are still outstanding. Current source/test proof is not a whole-suite pass.

final result: passed

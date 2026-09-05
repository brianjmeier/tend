# One mobile pairing form — 0.0.1-alpha.2

Physical iPad feedback exposed a split UI: the served pairing page navigated
to an older yellow launcher when opening the camera, and Cancel stopped on a
different Scan/Pair/Return to connection screen. The prior test explicitly
accepted that unwanted destination. The issue was reproduced with the real
launcher script and in computer-use screenshots; only the native camera bridge
was simulated for those browser checks.

## Behavior

- One visible code input with Scan beside it; there is no Pair or Back flow.
  A complete typed/pasted code connects immediately. Enter retries a refused
  code. Pending work disables competing input and reports its status.
- The bundled camera borrows the original form's draft and light/dark
  appearance. It uses the same neutral palette and Geist/Caveat fonts.
- Tablets at least 600px wide show the camera aperture below the form; phones
  use a full-screen preview. Cancel returns to the captured original URL, with
  its origin-bound credentials and the draft restored. There is no Return to
  connection button.
- Camera denial, scanner errors and invalid QR data leave the same usable
  form. Cancel fences late scan results. Bare-code QR parsing is exact, so
  arbitrary text cannot be truncated into a pairing-code lookup.
- Explicit scanning and typing cancel/fence old reconnect work. A delayed
  retry cannot replace the camera or a newer code lookup; ordinary automatic
  reconnection still works.

The native permission boundary remains narrow: only a selected remote origin
may request the fixed scanner handoff. The new context getter is bundled-only,
returns a bounded draft and appearance, and never exposes the captured URL.
The URL is still restored exactly, including its loopback port.

## Verification

- Full Bun 1.3.5 suite: **2,914 pass, 65 conditional skips, zero failures**;
  14,183 assertions across 248 files (291.24 seconds).
- Native suite: **110 library + nine interoperability + two version tests
  pass**; one existing launchd ignore, verified explicitly in the earlier
  release phase. Offline Android/iOS compilation passes.
- All TypeScript projects and the 303-module boundary/cycle check pass. A
  newly added relay test was also corrected to use the project's supported
  TypeScript library level.
- Bootstrap regression suite: **53 pass**, covering permissions, draft/return,
  strict QR validation, responsive styles, fonts, reconnect races and controls.
- Computer use reproduced the original yellow/duplicate screens and checked
  the new 820px tablet and 390px phone camera layouts. The served form was
  checked at 390px and 320px; a discovered grid overflow was fixed and final
  control bounds stay inside both widths. Browser console checks are clean.
- Independent review verified the final reconnect ownership fix and native
  access restrictions without further findings.

The public build is **0.0.1-alpha.2**. Mobile marketing remains **0.0.1**, with
installation build **1098**. Browser preview checks do not stand in for
physical camera capture.

## Installation

The Mac app and iPad package are installed and running. Desktop health reports
`0.0.1-alpha.2` ready. All 17 original session IDs remain, with no context error
frames. The iPad's in-place change from `0.1.96` to numeric `0.0.1`, build
`1098`, succeeded; installed metadata, launch and continued process execution
were verified through CoreDevice. This proves the lower public version can
install without uninstalling the existing app.

The previous 0.1.96 desktop app, consistent daemon state and LaunchAgent files
are preserved in `before-0.0.1-alpha.2` under the original dated Tend backup.
This update did not change configuration or authored context source.

Signed APK/IPA and verified checksums are at
`apps/mobile/dist/Tend-mobile-20260904-213012/`. The iOS development profile
still expires September 11, 2026 at 23:08:29 UTC.

The physical iPad draft → Scan → Cancel → QR test has been requested from the
user. Its result and final lock verification remain pending; available computer
controls cannot tap the iPad or press its top button over this Wi-Fi connection.

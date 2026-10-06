# Chrome quick wins — prepared, not applied

Scope: VIA-02 listed-item count disclosure, VIA-06 truthful recovery/request direction, VIA-08 static source-preparation disclosure. Production chrome is unchanged. Root owns BEFORE/AFTER captures and APPLY timing.

`chrome-wave.patch` covers kit rows.tsx and renderer Sidebar.tsx, StationPage.tsx, request-rows.ts. `chrome-source-disclosure.patch` is the independent SettingsPage.tsx chunk for sequential integration. The earlier ownership overlap with Settings copy was resolved by root; its separate patch remains convenient for review.

- The station-open button receives an accessible description combining the supplied total as N listed item(s) and existing authored attention count. The visible total remains unchanged and gets the same tooltip. This does not count sessions, reinterpret workflows, or add a focus stop. Existing sidebar model population stays untouched.
- Both frame locations derive the same label from the existing pending-version fact: Reload station when pending, Retry connection otherwise. They retain their supplied callback. Shell's existing callback already chooses onReload([id]) versus client.retry(); no retry behavior/RPC is added. Outgoing counts say outgoing request(s), or outgoing in short phone copy; incoming waiting wording stays as-is. No pending claim is made for outgoing requests.
- Only static preparation prose and quoted command text sit under native details/summary, Prepare or recover station source. It initially opens for incomplete source setup. The incomplete Banner, builder controls, typed source path, uncertain copy receipt, and generic station schema forms remain outside. Expanding does not run preparation or dispatch anything.

RED: `/opt/homebrew/bin/bun test packages/kit/src/panes.test.tsx packages/renderer/src/shell/Sidebar.health.test.tsx packages/renderer/src/shell/StationPage.test.tsx packages/renderer/src/shell/request-rows.test.ts packages/renderer/src/shell/SettingsPage.test.tsx` reports **84 pass / 13 expected failures**, 508 assertions across 97 tests. `/private/tmp/tend-chrome-red.log`. Failures cover new count descriptions, outgoing copy, both recovery branches, and native source disclosure. Both patch dry-runs pass. Existing Settings pending-copy receipt test is included unchanged.

Capture states/selectors:

1. Mixed authored/sidebar rows with needsYou and total: `[data-sidebar-section] [data-count]` and station-open button. Check number unchanged, hover title N listed items, accessibility description total plus attention, no extra Tab stop.
2. Same station frame with pendingVersion absent/present: sidebar `role=status` and header state disclosure. Buttons should mean Retry connection or Reload station respectively, preserving frame.detail and existing callbacks. Capture 244px sidebar and phone for label fit; do not invoke real recovery.
3. Header request badge `[data-request-count]`: incoming waiting plus outgoing, 0/1/many, desktop and phone. Ensure no phrase implies all outgoing requests await answers.
4. Settings Stations normal/incomplete source metadata: `section[aria-label="Prepare editable source"] details` and its summary. Normal collapsed, incomplete initially open; toggle with keyboard and inspect source text. Verify incomplete Banner and New station/source field remain outside and typed path/copy receipt stay identical.

After APPLY, rerun targeted tests and update any old label-only assertions in the directly affected shell integration test; do not rename unrelated daemon-lost Retry buttons. Source/test verification cannot establish real browser details-toggle focus or label geometry. No route, auto-tuck, core workflow, or account policy changes.

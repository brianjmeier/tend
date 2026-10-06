# Settings wording wave — prepared, not applied

Scope: VIA-09 preview uncertainty, VIA-10 fallback setup/live-edit boundary, VIA-12 account/secret/device scope. Product source remains unchanged until root BEFORE captures and APPLY. Only AgentSettings.tsx, CredentialSettings.tsx and PhoneSettings.tsx enter the source patch. SettingsPage.tsx is untouched, avoiding the independently prepared VIA-08 disclosure chunk.

## Exact bounded changes

- Unknown model/effort/launch facts say **preview unavailable**. Named or raw known values, no-effort-offered, explicit refusal and catalog-specific reasons retain their distinct existing branches. We never infer that a catalog is missing from an unknown launch preview or choose a model on the person's behalf.
- Agents scope: “Manage agent defaults and station overrides. Sign-in accounts are listed under the machine that holds them.” Expanded station override explains its station scope and clearing back to inherited settings. Existing “written to each reachable host” and disagreement messages remain authoritative.
- No fallback: existing choose-rules instructions remain, followed by “These choices are not applied until you add the first fallback.” Configured fallback: “Changes to this fallback are sent when selected; any refusal appears here.” This deliberately says sent, not saved: a write may fail. Existing configured rules summary is retained. Raw handoff identifier is not renamed without a complete semantics mapping; broader policy explanation is deferred.
- Credentials scope: “Credentials are secrets declared by stations. Manage agent sign-in accounts in Agents.” This remains true even in empty/loading/unreachable states, without asserting there are no secrets elsewhere.
- Connections scope: “Pair Tend devices and manage their connections. Agent sign-in accounts are managed in Agents.” This covers local pairing and scanner roles without claiming a connection succeeded. No controls or relay fields move; relay's blur-commit behavior is unchanged.

No SDK, launch, fallback, account, per-host write, auth or grant behavior changes. No new navigation route, parser, library, account creation or external service calls. Helpers use existing tokens and maintain phone padding; fields remain in their established positions.

## Test-first evidence

Owned tests changed in AgentSettings.test.tsx, CredentialSettings.test.tsx, PhoneSettings.test.tsx. Existing model union/alias/catalog tests now expect honest preview wording. Existing fallback behavior tests assert the matching branch explanation while already verifying zero writes before first rung and exact configure payloads afterward. Existing empty credential/disabled connection tests now assert scope descriptions with unchanged no-write outcomes. One added combined case distinguishes unknown default preview, named station model, unsupported effort, explicit station refusal and opening an override with zero writes.

RED before product source: `/opt/homebrew/bin/bun test packages/renderer/src/shell/AgentSettings.test.tsx packages/renderer/src/shell/CredentialSettings.test.tsx packages/renderer/src/shell/PhoneSettings.test.tsx` → **43 pass / 11 expected failures**, 274 assertions across54 tests. `/private/tmp/tend-settings-wave-red.log`. Failures are expected missing scope/boundary copy and changed unknown-preview labels; no parse/runtime failure. Existing dependencies were used; no install.

Prepared source patch: `settings-wave.patch`. Green is pending APPLY. Other agents' RED tests and unrelated source are excluded.

## Root capture targets

1. Agents: unknown default preview with a named per-station preview and an explicit refused station. Capture same data at desktop and narrow phone before/after. Check no fabricated model/effort and helper text doesn't crowd the controls.
2. Agents: null fallback with all three choices initially unset, then local draft choices; no policy write before Add fallback. Separately capture configured fallback with existing rule summary. Do not claim a universal save model.
3. Agents: expand a station override without changing it; station-scope helper visible. Opening does not configure.
4. Credentials: empty declared credentials and a read failure/unreachable fixture. Scope stays truthful, refusal remains legible; no secret entry.
5. Connections: off/no-code and on fixture; scope above existing controls, no pairing generation/rekey/relay change. Phone layout helper alignment checked.

After APPLY run the same54 tests, then shared renderer/build gates through root QA as appropriate. Reviewer should inspect actual patch and before/after evidence; no visual pass is claimed here.

Independent advocate review found no source blocker. Corrected the stale lower-case unknown-model expectation in AgentSettings.test.tsx to match model preview unavailable. Source remains held; this is a test/plan correction only, with green verification still pending APPLY.

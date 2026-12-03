# REL-04 — Update Tend without manually replacing the app

ID: REL-04
Status: in-review
Status was: in-progress
Type: task
Priority: launch blocker (Brian, 2026-09-13; macOS and Linux are required launch platforms)
Created: 2026-09-13 as REL-02 on `codex/launch-coordination`; renumbered 2026-09-16 because `main` gave REL-02 to the alpha gate
Blocked by: [REL-01](01-configure-release-credentials.md) for the installed proof — a signing key, a public channel and a first tagged release
Project: [Stations](../../stations/spec.md)
Spec: none (releases has no spec)
Difficulty: L
Model: Brian (human)
Effort: high

## Outcome

Users on macOS and Linux can discover and install a new Tend version without
manually downloading and replacing the app. State and user-owned contexts survive.

## Acceptance criteria

- [x] Define and deliver the supported update mechanism for each required
  desktop platform, including authenticity verification of update artifacts.
- [x] Show update availability, progress and actionable failure feedback.
- [x] Before restarting to apply an update, confirm that running agents will
  stop (the CH-02 wording); cancel leaves the current app running.
- [ ] Prove an installed release can update to a newer release on macOS and
  Linux without manual replacement, preserving user data and configuration.
- [x] Interrupted or failed updates leave a working installation or a clear
  recoverable outcome; test the supported failure/retry path.

## Decisions

- **Mechanism:** the upstream `tauri-plugin-updater` 2.10 crate, desktop only,
  driven from Rust. The renderer sees a plain snapshot through one port; the
  native side owns the checked artifact, the verified bytes and the one
  operation in flight. No JavaScript updater package, no daemon verb.
  Codex's vendored bounded-download fork of the plugin was dropped on
  2026-09-16 (Brian): a patch to re-prove on every plugin upgrade, to cap a
  download from our own signed endpoint.
- **Artifacts:** macOS DMG installs update through the signed `.app.tar.gz`;
  Linux AppImage, deb and rpm each update through their own signed package
  (`dpkg -i` / `rpm -U` under the plugin's privilege prompt). No package
  repositories. Eight manifest keys, format-explicit on Linux so a deb never
  receives an AppImage: `darwin-aarch64`, `darwin-x86_64`,
  `linux-{x86_64,aarch64}-{appimage,deb,rpm}`.
- **Channel:** this repository's GitHub releases (Brian, 2026-09-16). The
  manifest `latest.json` lives on a fixed rolling release tagged `updates`,
  because `releases/latest/download/…` skips prereleases and every alpha is
  one. The repository is private today, so no installed app can reach the
  channel until launch makes it public; until then a build truthfully says
  updates are unavailable.
- **Restart:** only a successful install asks for the restart, and only
  through the shell's existing exit path (`begin_exit_shutdown`, which
  retires the daemon). No silent restart, no new drain owner; CH-02 still
  owns the in-flight turn.
- **Fail closed:** the channel manifest is written only when all eight
  desktop entries of one tag exist on the release with their signatures. A
  partial run leaves the previous manifest in place.

## Scope

Mobile updates stay manual. Remote daemon updates belong to REL-03 (still on
`codex/launch-coordination`, not yet on `main`).

## Evidence and comments

2026-09-13 — Brian approved this as a launch blocker. A scoped source check found
no desktop updater configuration.

2026-09-14 — Codex drafted the renderer section, the port, the desktop adapter
and the native owner in `/private/tmp/tend-installation-updater`, and a
release-side manifest scheme in `/private/tmp/tend-updater-release`; neither
was committed. The native owner was never wired to a plugin.

2026-09-16 — Carried onto `claude/ota-updates-ticket-9eef98` and finished,
with Fable's review of the approach applied before the native wiring
(a missing `plugins.updater` block panics the shell; `restart()` off the
main thread parks the installer task, `request_restart()` does not; the
plugin's progress is per-chunk with no timeout or cap; a private repository
reads as a failed check, not "unavailable"; `createUpdaterArtifacts` in the
committed config breaks local builds; the rolling `updates` tag trips the
release workflow). Built:

- `native/tend-shell/src/desktop/updates.rs` — the plugin-backed backend,
  the five `native_update_*` commands, `tend://update-state`, the
  unavailable reasons, the restart through `begin_exit_shutdown`.
- `native/tend-shell/src/desktop/updater.rs` — the owner, now with the
  terminal `incomplete` phase and release notes.
- `packages/renderer/src/shell/UpdateSettings.tsx` and the desktop adapter,
  following the phase and notes.
- `tooling/release/updater.ts` — minisign verification in Bun (proven on
  minisign-verify's published vectors), the eight-key manifest, the
  no-rollback rule; `release.ts build` signs and collects the artifacts,
  `release.ts updater` publishes; `release.yml` gains the fail-closed job.

Proof at this stage: 14 cargo tests (the owner, and the backend against a
loopback channel signed with keys generated in the test — newer/equal/older,
tampered, truncated, wrong key, cancel closes the socket), 43 renderer and
adapter tests, 18 release-tooling tests; `cargo clippy`, `check-types`,
`check-deps`, `actionlint` clean.

Left for the human step, in order (`docs/releases.md`, "One-time updater
setup"): generate the updater key and add its two secrets, commit the public
key, create the `updates` release once, make the repository public and fill
`endpoints`, then two tagged releases for the N→N+1 proof on a Mac and on
each Linux format — with the rpm version-encoding check before the first
Linux release.

## Comments

### 2026-09-22 — spec review

Spec: **minor-gaps**. Proposed status: **in-progress** (launch-critical).
Ranked **#13 (P0)** in the 2026-09-22 prioritization.
Assignment: L · Brian (human) · high effort — Code is done (opus-level work already merged); what remains is entirely the human release/security-key setup and the installed-proof, which no agent can perform.

Out of date:

- Confirmed all the code the ticket's 2026-09-16 comment claims: native/tend-shell/src/desktop/updates.rs, updater.rs, packages/renderer/src/shell/UpdateSettings.tsx, and tooling/release/updater.ts all exist as named. tauri.conf.json's plugins.updater.endpoints is empty as documented (repo still private).

Definition gaps:

- The one remaining unchecked box ("Prove an installed release can update to a newer release on macOS and Linux without manual replacement") is an installed-proof that structurally requires two real tagged releases and a public repo — not something verifiable by reading code.

Needs Brian:

- Generate/store the Tauri updater signing key, make the repo public, cut two tagged releases for the N→N+1 proof — per docs/releases.md's 'One-time updater setup', all Brian-only steps.

Still waits on: REL-01.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

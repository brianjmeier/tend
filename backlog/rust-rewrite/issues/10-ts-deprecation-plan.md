> 2026-11-05: mobile is out of this plan. Brian: "we will come back to mobile later, after we have dropped the TSversion". Skip every phone, relay, iOS and Android step below; they return after TS is retired.

# 10 · Moving to the Rust app, then retiring TS

Status: ready-for-human
Status was: ready-for-human (several steps wait on Brian; see "Needs Brian")
Created: 2026-11-05

## Why
Brian's daily driver is the installed TS Tend (`/Applications/Tend.app`, bundle
`dev.michiadas.tend`, the build `TEND_BUILD_ID` names). The README's phase 6 says the Rust
app becomes the product "only then is the TypeScript/Tauri app retired", and until then
"the TypeScript/Tauri app stays the product and fully working". This is the order of that
move: what must be true first, what is carried, how both run at once, how automations hand
over, how to go back, and what is deleted at the end.

Rulings this plan keeps (not reopened here):
- **F3** (modules.md): two parallel apps, no migration period; the Rust app has its own
  bundle id, data folder, socket, ports and launchd label.
- **F5** (modules.md): "The Rust daemon does not read the TS state document."
- **Automations off on Rust until TS is deprecated** (Brian, 2026-11-02; written down as off at
  first boot, `crates/tend-daemon/src/lib.rs:537-545`).
- **No Theo work on the Rust build** (Brian, 2026-11-02; `issues/agent-rules.md:8`): scratch
  repositories only until he says otherwise.
- Agents never touch `~/.config/tend`, the installed app, ai-sharing or the real devbox
  (`issues/agent-rules.md:8`). Every step that does is Brian's.

## 1. Parity gates (all true before Brian switches)
1. **Port list empty or ruled.** `06` has no row left open: the 9 missing rows of 2026-11-05,
   and from 2026-11-04 R-419, R-425 and 7e0f8abc4b (Tend asking about reviewers), R-243
   (reviewers by rule), R-433 (Ready to merge), 5321c149d7 (who ends a spec writer), plus the
   open halves of R-262, R-354, R-448, R-470 and R-480. Each is built or ruled moot by Brian.
2. **The wire stands.** `cargo test -p tend-wire --test wire_gen` passes (it fails today on
   `seat`, `mcpServers`, `place`, `overlaps`; `06` 2026-11-05 "crates/tend-wire").
3. **Daily flows work in Rust**, each as a scenario Brian runs (run sheet step 11):
   - PRs: the GitHub code Tendy places PRs, the Lander hands owed sets to the Fixer and
     reviews to the Reviewer, merge rules hold, Auto merge and Fix these work
     (`scarves/github`, `scarves/plan/src/lander.rs`, `scarves/fixer`, `scarves/reviewer`,
     `tools/pr`).
   - Workers: a Builder takes a goal, works in its own worktree, pushes through `push`,
     starts helpers, compacts itself (`scarves/builder`, `tools/session`).
   - Backlog: plan rows from Linear, the Spec writer, batches, follow-ups (`scarves/plan`,
     `tools/plan`, `tools/tickets`, `scarves/spec-writer`).
   - Upkeep: reports filed, the keeper reads them (`scarves/upkeep`).
   - Safety: every gated call judged, Brian's rules file read, saved decisions
     (`scarves/safety-gate`, `scarves/safety-reviewer`, `tools/safety-rules`, `tools/verdicts`).
   - Pantry and Tunnels (`scarves/pantry`, `tools/databases`, `scarves/tunnels`).
   - Devbox: a real run, which `03` section 5 still owes (ssh through IAP, sign-out and
     Reconnect, a Linux build staged in the devbox's `builds/`, latency).
   - Phone: pairs and works on the home network (`03` section 5). Away from home it needs the
     relay (D17), which is not built; TS's phone reaches home through `apps/relay`.
4. **QA with computer use** done over every scenario above, real window, screenshots (step 11).
5. [x] **The side-by-side collision is fixed** (done 2026-11-08: the service is the install's own, `Install::own_name`): `tools/proxied/src/secrets.rs:15` keeps proxied
   sign-ins under `dev.michiadas.tend.proxied-mcp`, the TS app's own Keychain service, so the
   two apps share those items (`02`, "Proxied sign-ins share one keychain service"). Key it by
   the Rust install.
6. **A Rust build Brian can keep.** A development build runs on a per-checkout install
   (`dev.tend.dev-<hash>`, `crates/tend-world/src/install.rs:124`), and a release refuses to
   start without `--under` (R1/D32, `05` "Needs Brian"). Neither is a place to keep daily state:
   moving from one to the release later starts fresh again (F5). So the release path (section 6)
   must give a bundle that runs on `dev.tend` before Brian moves real work.
7. **Brian lifts "no Theo work"** for the repositories he moves, one by one.

## 2. Data: what is carried, what stays behind
F5 holds for the daemon: it reads no TS state. What Brian needs carried goes either by hand in
Settings or through a one-off importer outside the daemon (Brian decides which, "Needs Brian").
The importer, if chosen, is a new `cargo xtask ts-import` that opens TS's files read only and
never writes beside them; `--dry-run` prints what it would carry and changes nothing; without
it, it writes only through the running Rust daemon's own verbs over its socket, never into the
Rust state folder. It is deleted with TS.

TS's state, read only (paths from `docs/architecture.md` "File / Truth it holds" and the
installed app's data folder):
- `~/Library/Application Support/dev.michiadas.tend/`: `state-document.json` and `state-parts/`
  (sessions, draws, archive), `settings.json`, `accounts-v1.json`, `board.json`, `machines/`,
  `machine-endpoints/`, `page-filters.json`, `reports/`.
- `~/.local/state/tend/`: the stations' ledgers (`prs`, `workers*`, `backlog-workers*`,
  `upkeep/upkeep.json`, `asks.json`, `toolwrights`, `github-telemetry`).
- `~/.config/tend/`: the setup (links into ai-sharing). Never read by the importer; Brian's.

| What | Carry? | How |
|---|---|---|
| Live and resting work sessions | Only those Brian names; drain the rest first | Each TS session's program session id is in its launch record. The Claude Code and Pi adapters already fork a program session (`Resume::Fork`: `adapters/claude-code/src/launch.rs:90`, `adapters/pi/src/launch.rs:82`), but no verb takes one from outside today: needs a spawn input carrying a resume token. Its worktree is not moved: the new session gets a fresh Rust worktree on the pushed branch, so unpushed work is pushed in TS first. Dry run lists each session, program, branch and whether its work is pushed |
| Archived sessions and transcripts | No | Stay readable in the TS data folder and in each program's own history |
| Boards and draws | No | rebuild-boards: Rust gardens are fitted grids of regions; TS shapes do not map (port-rebuild.md) |
| Settings | Yes, by hand | Into Home's settings: ladders and fences (`models.agents`, `models.ladders`), `github.repositories`, `github.places`, `plan.team`, `safety.rulesFile`, `proxied.servers`, `machines.linked`. Personal config moves into Home's setup, never core. Dry run prints the TS values beside the Rust setting each maps to |
| Safety rules | Yes, by pointing | `safety.rulesFile` names Pi's `permissions.json`, the same file TS reads; Rust reads its format (`tools/safety-rules/src/lib.rs:1-5`). Nothing copied |
| Saved Safety decisions | No | Few and dated; agents propose again (`safety.propose`, 04 9i (i)) and Brian saves |
| Accounts and credentials | No | Brian signs in again in Settings › Accounts (`crates/tend-models/src/sign_in.rs`). No token is copied between apps |
| Machines and devbox | Yes, by hand | `machines.linked` names the devbox; the Rust far daemon is its own install there (section 4) |
| PR ledgers, merge rules, Draft holds | Draft holds carry themselves (a GitHub draft); `after:` rules by hand | GitHub is the shared truth and Rust reads it fresh. Dry run lists each PR's TS merge rules so Brian sets them again with `pr.merge_rules` |
| Backlog ledger, Linear | No | Linear is the shared truth; tickets in flight finish in TS before the move (drain) |
| Open asks | No | Answered or dismissed in TS before the move |
| Upkeep cases | Open ones only | Re-filed as Rust reports (`reports.file`); today R-471 and R-490 are open |
| Saved filters, layout | No | Rust saves its own (`boards.saveFilter`, `Layout::boards`) |

## 3. Stations and ai-sharing
- Rust scarves are compiled into the daemon from a fixed catalogue (README "Rules are Rust",
  "Scarves are a fixed catalogue for now"). Nothing in `examples/stations/` runs in Rust.
- **Freeze** `examples/stations/brian` when Brian moves his first repository: from then a TS
  station change is only a rollback-critical fix, and each gets a `06` row the same day.
- **The last mirror** to ai-sharing `brian-setup/tend` is taken at the freeze (`tend-mirrors`
  recipe). After that no mirror is made; the installed TS reads the frozen setup.
- What the setup holds that is personal (repository lists, models, `agent-policy.json`'s MCP
  servers such as Caras, the caveman and caras-export skills) moves into Rust Home settings.
  Two gaps: declared MCP servers wait on `06`'s `mcp.servers` row, and Rust has no setting that
  adds a skill (a scarf's skills are compiled, as in `scarves/fixer/src/lib.rs`), so Brian's
  station-supplied skills (`lib/caveman-skills.ts`, `lib/caras-skill.ts`) need a home ("Needs Brian").
- At retirement `examples/stations/` is deleted (section 8). The setup's `contexts/` and the
  `~/.config/tend` link are Brian's to remove in ai-sharing; Pi's `permissions.json` stays, as
  Rust reads it.

## 4. Side by side
Both run on the Mac at once and share nothing Tend owns:

| | TS (installed) | Rust release | Rust dev build |
|---|---|---|---|
| Bundle | `dev.michiadas.tend` | `dev.tend` | `dev.tend.dev-<hash>` |
| Data folder | `~/Library/Application Support/dev.michiadas.tend` | `~/Library/Application Support/dev.tend` | `…/dev.tend.dev-<hash>` |
| Daemon | its own, socket `tend.sock` | its own, `daemon.sock` | its own, `daemon.sock` |
| launchd label | `dev.michiadas.tend.daemon` | `dev.tend.daemon` | `dev.tend.dev-<hash>.daemon` |
| Phone gateway port | 7420 | 7520 | 20000-29999 |
| Worktrees | TS clones | `…/dev.tend/worktrees` | inside its data folder |

(Rust values: `crates/tend-world/src/install.rs:107-160`; launchd: `crates/tend-supervise`.)

Shared on purpose: the programs (Claude Code, Pi, Codex) and their own config, git and `gh`
credentials, gcloud, Pi's `permissions.json`. Shared by mistake: the proxied Keychain service
(gate 5).

Rules while both run:
- Never `launchctl` the TS label, never write `~/.config/tend` or the TS data folder from Rust
  work. Rust's supervisor only boots and kicks out its own label.
- **The devbox.** TS's far daemon is the systemd unit `dev.michiadas.tend.daemon`. Rust's far
  daemon is its own install there: unit `dev.tend.daemon.service`
  (`crates/tend-machines/src/lib.rs:274`), data `~/.local/share/dev.tend`, worktrees
  `~/tend-worktrees/dev.tend`. Both may run; **one version owns a repository on the devbox at a
  time**, the same split as on the Mac (section 5). The TS unit keeps running until retirement,
  so rollback needs nothing on the devbox. The first real Rust run there is Brian's (agent
  rules), and Sync must first copy Home's build over (9l lean (b), not built).
- Each phone app is its own install (`dev.michiadas.tend` and `dev.tend`), so both can be on
  the phone.

## 5. Automations
- Rust's switch is one Home setting, `automations.run`, off at first boot. While off, Tend holds
  every start, hand-off, mail, push, non-read tool call and HTTP write that nobody pressed for,
  and runs them once it is on; what Brian presses always runs
  (`crates/tend-runtime/src/automations.rs:1-9`).
- **While side by side, Rust automations stay off** and Rust is used on scratch repositories
  only. Brian's own presses still act, so he never presses in Rust on a PR TS also tends.
- **Who acts on what.** The Rust code Tendies act only on the repositories in
  `github.repositories` and the Linear team in `plan.team`; TS acts on its setup's lists. A
  repository or team is in exactly one of the two, never both.
- **Turning them on (cutover day):** (1) TS's rail off and nothing running in TS for the moving
  repositories; (2) those repositories and the team removed from TS's settings; (3) added to
  Rust's `github.repositories` and `plan.team`; (4) `automations.run` on in Rust. All
  repositories move at once, since the switch is global. Moving one repository at a time with
  automations on would need a per-repository switch, which does not exist and would bend the
  ruling ("Needs Brian").

## 6. Release path
Blocking, all Brian's (he said "later" on the keys; `04` 9i "12 later"). Nothing here is guessed:
- **Update key**: a minisign key pair, password-protected; public half compiled in as
  `TEND_UPDATE_KEY`, secret half for `cargo xtask release --key`, password in
  `TEND_UPDATE_KEY_PASSWORD` (`05` "Needs Brian"). TS's updater key (`~/.tauri/tend.key`) is
  his too; whether to reuse it or keep the lines apart is his call.
- **Where releases are served** (`--base-url`) and the publish step, which does not exist
  (`05`). TS publishes GitHub releases (`docs/releases.md`); the same repository is the lean.
- **Apple Developer ID** and notarization for the macOS bundle (the dry run carries only ad-hoc
  signatures), registered for `dev.tend` (`docs/releases.md` registers `dev.michiadas.tend`).
- **A ruling on `--under`**: a bundle opened from Finder has none and R1 refuses to start
  (`05`). Blocking for any release, gate 6.
- **iOS**: the Apple team, `dev.tend` with an App Store Connect record and a TestFlight group,
  an Apple Distribution `.p12` and password, a provisioning profile, an App Store Connect API
  key (`03` section 5 "Signing").
- **Android**: an upload keystore, alias and passwords (`03` section 5).
- **mise targets**: adding `aarch64-apple-ios`, `aarch64-apple-ios-sim` and
  `aarch64-linux-android` to `mise.toml`; today those builds run on an unpinned toolchain with
  `--ignore-rust-version`, which a release must not (`03` section 5).

Then, agents: the publish step; every release builds the phone apps with it, since the phone
must match the Mac's version; the relay (D17) before the phone is used away from home.

## 7. Rollback (a bad work day on Rust)
The TS app and its data stay installed and untouched until section 8, so going back is:
1. In Rust, `automations.run` off. Push anything unpushed in Rust worktrees.
2. Move the repositories and team back: out of Rust's settings, into TS's.
3. TS's rail on. Open TS with `open /Applications/Tend.app` (never `open -a Tend`, which
   picked a backup copy once); if its daemon is stale, `launchctl kickstart -k
   gui/501/dev.michiadas.tend.daemon` first, then open.
4. The devbox needs nothing: the TS unit never stopped.

Carried back by themselves: PRs, reviews and tickets (GitHub and Linear are the truth).
Left in Rust: its sessions (their conversations stay in each program's history), open asks,
plan rows, saved decisions. A rollback is written up in `06` as rows, and the switch is tried
again only once they are fixed.

## 8. Retiring TS
When: after Brian has worked a stretch of days on Rust with automations on and no rollback
(he names how long), with the phone on the Rust app and the devbox on the Rust daemon.

Brian: quits TS, boots out `dev.michiadas.tend.daemon` on the Mac, stops and disables the devbox
unit, and moves the app out of `/Applications`. The TS data folders stay where they are as an
archive until he deletes them.

Agents, in order, each its own commit:
1. **The wire leaves TS.** `crates/tend-wire/src/gen` is generated from
   `packages/tend/src/catalogue.ts` by `write-gen.ts`: the gen files become Rust-owned source,
   and `write-gen.ts` and `tests/wire_gen.rs` go. Then the `station` rename the leak list keeps
   for the wire (`04` For Brian: "at the finish line, when TS goes") and the `Board` rename (`07`).
2. **Delete the TS tree**: `apps/` (cli, daemon, desktop, mobile, relay, site), `packages/`
   (boards, kit, protocol, renderer, tend), `native/tend-shell`, the TS parts of `tooling/`,
   the root `tests/acceptance` (Bun; `dioxus/tests/acceptance` stays), `examples/stations`, `poc/`, `package.json`, `bun.lock`,
   `bunfig.toml`, `tsconfig.json`, and the TS lines of `mise.toml` (bun). `apps/relay` and
   `apps/site` only once Brian says what replaces them.
3. **Docs**: root `README.md` and `AGENTS.md` (the tree, Effect, React, Tailwind kit, Tauri and
   Zellij lines all describe TS), `docs/architecture.md`, `docs/releases.md`,
   `docs/daemon-runtime-ownership.md`, `docs/design-system.md`, `docs/cli.md`, the mobile docs,
   `docs/agents/station-rules.md` (stations become scarves), `dioxus/README.md`, and this
   folder's README "How it is built" and phase 6. ADRs stay as records.
4. Memory notes on TS installs and mirrors (`tend-installs`, `tend-mirrors`) are marked history.

## 9. Checklist
Owners: **A** an agent, **B** Brian. ⚑ needs Brian.

| # | Step | Owner |
|---|---|---|
| 1 | Regenerate the wire, `seat: None` at the 9 sites, refuse a named seat (`06` crates/tend-wire) | A (tend-daemon) |
| 2 | Build the other 2026-11-05 missing rows; daemon rows one at a time | A |
| 3 | ⚑ Rule the open rows: commits-only first line and second pass, R-488 under Auto off, R-419/R-425/7e0f8abc4b, R-243, R-433, 5321c149d7 | B |
| 4 | Build what 3 keeps; mark the rest moot in `06` | A |
| 5 | ~~Key the proxied Keychain service by install (gate 5)~~ done 2026-11-08 | A |
| 6 | Finish run sheet steps 9l, 10, 11 (QA with computer use, scenario list) | A |
| 7 | ⚑ Rule `--under` for a Finder bundle, and hand over the update key, Developer ID, release host | B |
| 8 | Publish step; a signed `dev.tend` release that runs from Finder | A |
| 9 | ⚑ iOS and Android signing, mise mobile targets | B |
| 10 | Phone release beside each Mac release; the relay (D17) | A |
| 11 | ⚑ First real devbox run of the Rust far daemon; Sync copies the build | B, then A |
| 12 | ⚑ Choose: carry by hand, or build `ts-import` (and which rows of section 2) | B |
| 13 | If chosen: `cargo xtask ts-import --dry-run`, read only; Brian reads its report | A, then B |
| 14 | ⚑ Run the scenario list on the release, side by side, automations off | B |
| 15 | ⚑ Lift "no Theo work" for the repositories that move | B |
| 16 | Freeze `examples/stations/brian`; last ai-sharing mirror | A, with B's OK |
| 17 | ⚑ Drain TS: rail off, in-flight work finished or pushed, asks answered | B |
| 18 | ⚑ Move settings (and sessions, if carried); repositories and team out of TS, into Rust | B (A runs the importer) |
| 19 | ⚑ `automations.run` on in Rust | B |
| 20 | ⚑ Work on Rust for the stretch Brian names; rollback (section 7) if a day fails | B |
| 21 | ⚑ Quit and unload TS on the Mac and the devbox; keep its data | B |
| 22 | The wire leaves TS; delete the TS tree; docs | A |
| 23 | ⚑ Remove the setup's TS contexts and `~/.config/tend` link in ai-sharing | B |

## Needs Brian
1. Carry by hand or with a one-off importer (F5 keeps the daemon fresh either way), and which
   sessions, if any, come along.
2. The commits-only first line and second pass: port them, or does the Reviewer's self-review
   cover the ADR's aim?
3. Automations: all repositories at once (the ruling as written), or a per-repository switch.
4. When "no Theo work" lifts, and for which repositories first.
5. `--under` for a Finder-launched bundle; then the keys and accounts in section 6.
6. Where Brian's station-supplied skills (caveman, caras-export) live in Rust.
7. What replaces `apps/relay` and `apps/site` before they are deleted.
8. How many clean work days before TS is retired.

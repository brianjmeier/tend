# Rules for every agent in the drift round (Tend Rust rewrite, `dioxus/`)

The screens follow the Tend Gardens design, `backlog/rust-rewrite/design/gardens.html`. Do not look at TS screens or layouts. TS is a source only where `port-rebuild.md` says Port, for `known-issues.md`, and for behaviour with no design. The plan docs are `backlog/rust-rewrite/{README,gardens-build-plan,port-rebuild,modules}.md`; "Rulings of 2026-11-02" in the build plan overrides the rest. The work list is `backlog/rust-rewrite/issues/03-drift-from-plan-20261102.md`: tick what you land. If the plan and what you find disagree, stop and report it instead of choosing.

- Load rust-skills first. Test first, smallest change. Finish with a /simplify pass.
- A UI slice is not done until you have looked at a real-window screenshot beside the design's screen. Headless checks hid an unstyled app once. Hand back the screenshot paths.
- Run `mise exec -- cargo …` from `dioxus/`. Plain separate git commands: no `git -C`, no chaining. Remove nothing outside your worktree.
- Never touch ~/.config/tend, the installed app (dev.michiadas.tend.*), ai-sharing or the real devbox. No global installs. Never any Theo repo, PR, ticket or Slack.
- Test daemons use `--under <temp dir>` with ANTHROPIC*, CLAUDE*, *API_KEY and LITELLM* stripped from the env. Real agent turns run only on Brian's Claude subscription, on Haiku, in throwaway temp repos, and only when needed. Afterwards stop the daemon and check no `claude` process is left. Run recipe: `dioxus/owners/integrator.md` "Running the app locally".
- Automations stay off.
- Module cards live in `backlog/rust-rewrite/modules.md`. Never add card lines to D1, D34, D7, C4 or C9.
- Security: take only cheap, real authorization holes; log skipped ones in `backlog/rust-rewrite/issues/02-security-findings-to-revisit.md`. No fix loops.
- Disk: a worktree's build cache reaches 40 GB and several agents run at once. Once your work has landed, run `mise exec -- cargo clean` from `dioxus/` in your worktree, before you hand back.
- Scratch files: the scratchpad is shared, so name yours after your step (`gates-step9.sh`), and never reuse another agent's. The screen may be locked overnight (`CGSSessionScreenIsLocked` = 1): WebKit then reports `hidden` and paints nothing. To get real pixels, use an uncommitted patch to the test build that calls `_setWindowOcclusionDetectionEnabled:` with NO on the window and toggles it, and drive clicks by JS from a file. Say so in your hand-back, and say what wasn't tried with a real pointer.
- Gates before each push: fmt; clippy `--workspace --all-targets -D warnings` plus tend-app `--features desktop --all-targets`; `test --workspace`; xtask boundaries, leaks, `scarf-diff origin/main` (split tools/scarves pushes from core pushes), `edge-tests origin/main`; traceability for modules touched; acceptance including `--features real-process`; for app changes, `mise exec -- cargo test -p tend-app --features desktop --test sheet_window` (needs a screen). For sprites, the face or scarf tokens, from `backlog/tendy-companion/animation-sprites/`, neither needs a screen: `python3 -B verify-assets.py` and `PLAYWRIGHT_CORE=<an existing playwright-core> python3 -B measure-displayed.py --out <temp dir> --budget` (headless WebKit and Chromium; set `WEBKIT_RUN=<pw_run.sh>` if its WebKit isn't the matching one).
- Push straight to main: `git fetch origin`, `git rebase origin/main`, `git push origin HEAD:main`. Never force, never a PR. Others push in parallel: keep to your task's modules. Commit trailers:
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_018NCr7L2r9epZp2QVFa1ue9
- Hand back: landed or not and main's head, what you built, proof you saw, what is left, the first failure, and any disagreement with the plan.

Component look: where the Gardens page doesn't show a component (inputs, menus, tabs, composer, toasts and so on), use the shared boards in `backlog/tendy-companion/design-system-2026-10-07/screens/` (00–10 and 19; read that folder's README). The Gardens page wins wherever both speak. Its station boards (11–18, 21) are old screens: never a reference. Its left-border accents are retired.

Design, then implement (Brian): read the design board first and build that. If the design lacks what the build needs, draw it there first, then build it. Keep the design system small and sane: it gains only what a screen needs. When you finish, the app and the board match.

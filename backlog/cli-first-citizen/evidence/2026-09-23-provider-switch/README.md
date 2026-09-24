# PR #282 live proof, 2026-09-23

Taken on the real app (desktop renderer over a daemon started from this branch,
isolated state, headless Chromium).

- `provider-switch.webm`, `01`–`04`: one conversation moves pi → Claude Code →
  Codex from its Provider menu. The programs are the acceptance suite's
  deterministic peers (`tests/acceptance/agents/fake-*`), so the replies echo
  what each program was handed: Claude Code's reply shows the carried history
  it received. The menu shows the availability states: installed (pi, Claude
  Code, Codex), not installed (OpenCode, absent from PATH) and not signed in
  (an adapter that declares its own status command). Codex's
  `item/permissions/requestApproval` is a card on the conversation, answered
  from the card; the session shows it waiting until it is answered.
- `05`, `06`: a real Claude Code (2.1.280, sonnet) in a Tend session, taken at
  `f7a51d03` from the shipped Linux daemon bundle: an approval card for a
  `tend call board.read`, then its summary of `board.read`, `board.patch` and
  a refused out-of-scope `tend call actions.shells.open-shell`. Credentials
  reached the daemon only as `ANTHROPIC_BASE_URL` and
  `CLAUDE_SESSION_INGRESS_TOKEN_FILE` (a path); every capture was scanned for
  both and for the token itself.

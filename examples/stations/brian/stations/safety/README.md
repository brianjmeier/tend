# Safety

The checker for Tend's permission gate
([ADR](../../../../../docs/adr/2026-10-09-permission-gate.md)). The agent
policy names it (`permissions.checker: "safety"`) and the doors it judges.

## How a call is judged

1. **Native asks** — Claude Code's `AskUserQuestion` and Pi's `ask_user` are
   refused before the rules with "Ask with mcp__tend__sessions_ask", so a
   question goes to the person's board, not a terminal dialog. Permission
   prompts are untouched.
2. **Rules** — `~/.pi/agent/permissions.json`, the file Pi's checker reads.
   Its `bash` lists judge shell commands. The project's
   `{cwd}/.pi/permissions.json` can only narrow them: its `deny`,
   `denyAbsolute` and `check` count only where they are stricter than the
   shared verdict, its `pushAllowBranches` keeps only the shared file's
   branches it also names (or stands alone when the shared file names none),
   and its `allow` and `mode: "replace"` are ignored. A `tend` key that
   Pi ignores holds the other kinds: `edit`, `read`, `mcp`, `tend`, `web` and
   `other`, each with `allow`, `deny`, `check` and `denyAbsolute`.
   - In a pattern, `*` matches anything, `~/` is home and `{cwd}` is the call's
     working directory.
   - A shell command is judged link by link, across `&&`, `||`, `;`, `|`, `&`
     and new lines.
   - A substitution or a file redirection is never allowed by a pattern alone.
   - A path is judged where `..` lands it.
   - Pi is gated: its own bash checker stands down once Tend's gate is loaded
     in that Pi, so Safety alone judges it. Pi's run profiles
     (`PI_PERMISSION_PROFILE_PATH`) are not read.
3. **A lead's own word** — a call that carries a policy (a station's policy
   rides only a call from the session wearing its ref: a lead on its own
   presses), and whose input names a number Brian typed anywhere in the
   conversation, is allowed. A pattern never allows such a call; a deny still
   refuses it. Every other caller's call carries no policy and follows step 2.
4. **The reviewer** — everything else goes to "Safety reviewer", an unlisted
   conversation.
   - Its agent comes from the agent policy, like a Worker's (Settings › Agents ›
     Safety), and falls back the same way.
   - It reads Pi's `agents/permission-reviewer.md` as its policy, each call
     with who makes it, the station's policy, and the conversation since its
     last check of that session.
   - It answers through `actions.safety.verdict`. A check waits for it as long
     as the gate still listens (`CHECK_PATIENCE_MS`, five minutes), so a slow
     reviewer's verdict still counts after the agent heard its call is pending.
   - After 50 checks it is replaced.
   - Every other call it tries is refused, except `mcp__tend__*` and Pi's
     `codemode` tool, which reach Tend, where each call is judged on its own.

## The page

- **Refused calls**, each with **Allow once** and **Always allow**. Always
  allow adds the exact call to its kind's allow list.
- **Rules**: every list that holds a pattern, with **Add rule** and ×.
- **Every check** since the daemon started.

Overrides and rule edits are the person's alone.

## Settings

`SAFETY_RULES_PATH` and `SAFETY_POLICY_PATH` override the two Pi paths.

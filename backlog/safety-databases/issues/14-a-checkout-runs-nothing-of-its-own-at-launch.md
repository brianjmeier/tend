ID: SAFE-14
Status: needs-triage
Type: bug
Created: 2026-12-04
Project: safety-databases
Spec: [Safety and Databases: what the old app had and the new lacks](../gaps.md)

# A checkout runs nothing of its own when a Tendy starts in it

**Why**: Tend's gate sees a Tendy's tool calls and nothing else. Claude Code runs with `--dangerously-skip-permissions`, which also skips its project trust step, so whatever a checkout's own files tell the program to run at start runs with no one asked. On 4 Dec a checkout's `.mcp.json` server was found starting this way, and the launch now turns off every one the person has not approved; a `.mcp.json` above the checkout (its git work tree root, or the launch folder outside any) is the person's own and always loads, as Brian ruled. The same class was open before that day and still is: a checkout's `.claude/settings.json` (or a committed `.claude/settings.local.json`) can name hooks, `SessionStart` among them, and Tend's own settings say `disableAllHooks: false`, so they run at launch outside the gate. A Reviewers-garden Tendy on someone else's pull request runs that author's commands before it reads a line.

**What**: A Tendy started in a checkout runs no command the checkout itself names, on any program, until the person has trusted that checkout in their own setup; Tend's own hook, the person's own hooks and the person's own servers still run.

**How**: Read what each program runs from a checkout at start, live on this Mac, the way the `.mcp.json` probe was read (a scratch repository whose file writes the time to a file):

- Claude Code: project and local settings hooks (`SessionStart`, `UserPromptSubmit`, the tool hooks beside Tend's), and settings that run a command (`apiKeyHelper`, `awsAuthRefresh`, `awsCredentialExport`, `otelHeadersHelper`, `statusLine`), plugins a checkout's settings enable, and whether `--settings` can switch a checkout's hooks off without switching the person's off (Claude Code 2.1.337 skips project settings for MCP approvals unless the project is the home folder, and reads local settings only when git does not track them).
- Pi: whether it loads extensions, MCP servers or settings from a checkout's `.pi` folder, and whether Tend's launch already keeps them out.
- Codex: whether a checkout's `.codex/config.toml`, its MCP servers or hooks load in a project the person has not trusted, and how Tend's thread settings meet Codex's project trust.

Then, per program, do at launch what the program's trust step would have done, as the `.mcp.json` fix does in `packages/programs/src/claude-code/project-servers.ts`: the person's own approvals decide, and nothing the checkout holds can approve itself.

Left by the `.mcp.json` fix: something already running in the checkout can change its `.mcp.json` between Tend's read and Claude Code's; an allow-list closes it only as `allowedMcpServers` in `--settings` (proved live; `enabledMcpjsonServers` with `enableAllProjectMcpServers: false` is not), which gates every scope, so it needs every server of the person's (user, plugin, claude.ai, Tend's own) named.

**How it is proved**: For each program, a scratch checkout whose hook, extension or server writes a file: a Tendy launched in it leaves no file, and once the person trusts that checkout in their own setup it does. The person's own hooks and servers still run in both.

- 4 Dec: filed beside the fix that keeps a checkout's unapproved `.mcp.json` servers off. Not begun.

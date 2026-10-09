# Slack station — reads through `invoke`, Workers in Slack's agent mode

Status: follow-up plan (2026-10-09), after arrow-semantics slices 1–3. Not
built. Paths relative to `examples/stations/brian/`.

## Why

`watchSlack` (`stations/workers/monitors/slack-watch.ts`) reads Slack
inside each monitor's check: it pulls Brian's Slack MCP user token from
`~/.pi/agent/mcp-auth.json` through `api.run` and calls
`conversations.replies` / `conversations.history` itself. No station owns
Slack, so nothing grants, journals or rate-limits those reads, and every
monitor touches the token file. Brian also wants Workers reachable from
Slack the way Slack now presents agents.

## Part 1 — a Slack station that owns Slack

- New station `stations/slack/` (userland, like PRs): owns the Slack
  credentials and serves read actions — `readThread { channel, thread }`,
  `readChannel { channel, after }` — returning the normalised messages,
  edits, deletions and reactions `slack-watch.ts` computes today.
- Monitor checks gain `api.invoke(operation, input)`: the runner already
  holds the owner's `invoke` port (slice 1); the check calls it as the
  monitor's owner, so each read is admitted under that Worker's grant and
  journaled on-behalf. `watchSlack`'s generated source switches from
  `api.run` + token file to `api.invoke("actions.slack.readThread", …)`.
- `lib/worker-capabilities.ts` grants `actions.slack.{readThread,readChannel}`
  to Workers (a Worker without the grant cannot watch Slack).
- One place keeps Slack's rate budget (as `lib/github-budget.ts` does for
  GitHub) and caches a read every monitor of the same thread shares.

## Part 2 — Workers in Slack's agent mode

Slack's **Agent App** experience (2026): an app switched to agent mode
lives in the person's Messages tab as one DM conversation with real threads,
can show a working status, stream replies, and see what the person is
looking at. Set in App Settings → Agents & AI Apps → Agent App, or in the
manifest by replacing `assistant_view` with `agent_view` plus an agent
description. The switch is one-way; new apps default to it; admins can
turn the experience off per app.

What the Slack station would do with it:

- **Inbound:** a DM or @-mention to the Tend app opens or continues a
  Worker (one Slack thread ↔ one Worker), delivered as that Worker's mail
  with a `slack` tag; `app_context_changed` tells it which channel the
  person is viewing, passed as context, never as instructions.
- **Status:** while the Worker is working, `agents.sessions.setStatus`
  (legacy `assistant.threads.setStatus`) shows it; `agents.sessions.rename`
  titles the thread with the Worker's name.
- **Replies:** the Worker's answers stream back with `chat.startStream` /
  `appendStream` / `stopStream`; `agent_session_stopped` (the person's stop
  button) stops the Worker's turn.
- **Transport:** Socket Mode (an app-level token), so the daemon needs no
  public URL.
- **Scopes/events:** `assistant:write`, `chat:write`, `im:history`,
  `channels:history` (+ `groups:history` for private channels); events
  `message.im`, `app_home_opened` (tab `messages`), `app_context_changed`,
  `agent_session_stopped`, `agent_session_title_changed`, `app_mention`.

## Open questions

1. **Whose identity reads Slack?** Today it is Brian's *user* token (sees
   everything he sees). An Agent App uses a *bot* token (sees only channels
   the app is in). Keep the user token for reads and the bot for the agent
   DM, or move both to the bot?
2. **Credentials:** through Tend's secret ask (as the gcloud sign-in does),
   or keep reading Pi's MCP auth file for the user token?
3. **Who may talk to Workers from Slack:** only Brian, or anyone in the
   workspace who can DM the app (each message then needs an owner check)?
4. **Order:** Part 1 alone first (small, no Slack app to create), Part 2
   after?

Sources: [A better DM experience for your Slack agent](https://slack.dev/a-better-dm-experience-for-your-slack-agent/),
[Agent entry and interaction](https://docs.slack.dev/ai/agent-entry-and-interaction).

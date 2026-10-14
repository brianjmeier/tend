# Mail between sessions: Tend's, not the person's

Brian, 2026-10-14: mail another session sends must stop arriving as if he
had typed it. It belongs on the agent's side, looks like a tool call, and
shows the whole message only when inspected. Reference: a 45 s recording of
another product's inter-session messaging (`~/Desktop/mail-reference.mov`).

## What the reference does

- The received message is one muted line on the agent's side:
  `Received message from <session name> ›`. The session name is an
  underlined link that opens that session. No bubble, no body; the agent's
  own reply right under it says what the message meant.
- The send is the same shape on the sending side:
  `Messaged another session, used a tool ›`.
- Nothing about it is the person's: no edit, no queue caption, no retry.

## What Tend did (2026-10-14, before this change)

| Step | Where | What happened |
|---|---|---|
| Frame | `apps/daemon/src/sessions/mail-delivery.ts` `mailDeliveryMessage` | Every undelivered message joins one text: `[tend mail] Coordination messages…` then per message `from session <callsign> · via … · tags … · message N` and the body. |
| Hand over | `mail-delivery.ts` `deliver` → `port.deliverMail` → `conversation-host.ts` `deliverMail` | The text goes to the program as a user prompt (`promptLive`/`sendPrompt`), or is held by Tend (`heldMail` → `hold`, `from: "mail"`) while the program cannot take it. |
| Queue | `conversation-host.ts` `heldQueueOf`, program `queue` events | The waiting text is a plain `{ delivery, message }` queue entry. |
| Transcript | programs echo the prompt (Claude Code, Codex, Pi transcripts; the daemon's own echo for event programs) | The echo is a plain `role: "user"` item. |
| Renderer | `chat-session.ts` `entryFromRow` sniffed `deliveredMail(text)`; `outgoing-messages.ts` `observeQueue`; `Transcript.tsx` `QueuedRow` | A delivered item became a "Messages" block; a queued one became the person's right-hand bubble with `Queued… · Steer` — the screenshot Brian sent. |

Other leaks of the same mistake: the delivered row was a fork point (Edit
message); withdrawing the program's queue handed queued mail to the person's
composer; mail stamped the session's `lastPromptAt`; held mail and the
person's held words joined into one turn.

## Decisions

1. **The daemon marks mail; the renderer never reads the framing.** The
   daemon wrote `[tend mail]`, so the daemon reads it back, in one place:
   `withSaid` (`conversation-state.ts`) stamps every user row with `mail:
   DeliveredMail` when the row opens with Tend's mail line, and
   `withQueuedMail` does the same for queue entries. A program cannot claim
   mail: any `mail` it sends is dropped and recomputed. The stamp rides the
   wire as an optional key beside `turn` (same precedent, additive decode).
2. **Why read the framing instead of keeping a record keyed by fingerprint.**
   Every program echoes the prompt verbatim (tested for Claude Code, Codex and
   Pi transcripts; event programs get the daemon's own echo), the mail text
   is needed anyway for history written before this change, and one reader
   covers live events, resting transcripts, pages and queues. A record keyed
   by fingerprint would add a persisted shelf and still need the reader for
   old history.
3. **One voice per held turn.** Held prompts drain as consecutive runs of one
   voice (`person` or `mail`), so a turn is either the person's or Tend's —
   never both. This changes the old "held messages go together as one turn"
   to "together while they share a voice".
4. **Mail is never the person's prompt.** No `lastPromptAt` stamp, no
   recall/sent history, no fork point, never handed to the composer by
   withdraw (mail withdrawn from the program's queue goes back into Tend's
   hold).
5. **The shape** (kit `MailTurn` + `MailHeading`, `Trace` kind `mail`):
   - Received: `› ✉ Message from <session chip> <first line, faint, truncated>`.
     A 24 px trace row in the tool-call family, on the agent's side, folded.
     The chip opens the sender's session and does not fold the row. A station
     sender shows its id; the person shows as "you".
   - Opened: the whole body as Markdown under the trace's fold rule, then one
     mono faint line `via workers/reply · workers/brief · message 7` (only the
     parts the message has).
   - Waiting (queued, not yet heard by the program): the same row with the
     trace word `waiting` at its end. No `Queued…`, no Steer, no Delete.
   - Sent: the agent's `sessions.send` tool call draws its heading as
     `› ➤ Message to <session chip> <first line>`; opening it shows the tool's
     ordinary body. Recognised by the Tend procedure name across the MCP
     spellings (`mcp__tend__sessions_send`, `tend/…`, `tend_…`).
   - No left-border accent, no caption, no legend, no countdown. The fold
     rule is the existing tool-trace rule (neutral `line-strong`).
6. **One row per letter.** Six reports delivered in one turn are six rows,
   each with its own sender — the turn boundary is the program's concern.

## Mock

Real components in the visual harness, state `chat-mail` / `chat-mail-dark`
(`tooling/visual/src/visual-fixtures.ts`):

- `desktop-light.png` — folded: a sent row, a received row, a waiting row.
- `desktop-light-open.png` — the received row opened.
- `desktop-dark-open.png` — the same in dark.
- `narrow-dark-open.png` — 400 px wide.

## For Brian

- **Pi codemode sends** go through the `codemode` tool, so the sending side
  shows the codemode row, not `Message to`. Drawing it would mean reading
  `tools.mcp__tend__sessions_send(...)` out of code — left alone.
- **Station guidance** still names `[tend mail]` (`examples/stations/brian/lib/lead.ts`,
  `stations/safety/brief.ts`): agents still receive it, so it stays true.
- **Gist = first non-empty line.** The reference shows no gist at all; you
  asked for one. If long first lines read as noise, the row can drop to
  sender only.

## Brian, 2026-10-14
Accepted as built: mail and his words go as separate turns; codemode sends stay a codemode row; the
gist stays (first line); station code (`lib/lead.ts`, `stations/safety/brief.ts`) keeps detecting
mail by its text for now.

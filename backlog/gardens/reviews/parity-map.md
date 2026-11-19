# Parity map: what the old Tend app does that the rebuild in `next/` does not

Read on 18 November 2026 from checkout `t3/c5e76ab9` at `57b135b80`, the
same branch as the brief's checkout. No code was run. "Old" paths are
from the repository root, "new" paths are under `next/`. Line numbers
are the file as it stands at that commit.

Each row gets one verdict:

- **carried**: same behaviour.
- **thinner**: carried with less; the row says exactly what is lost.
- **missing**: the rebuild has nothing for it.
- **ruled**: a ruling of the person's changed it. The row quotes the ruling
  and says where it is written. The ruling of 13 November that stations
  are replaced by gardens (`AGENTS.md`, "Gardens") counts here only where
  the old behaviour belonged to a station; the row then names what
  replaces it and whether that exists.

Rulings this map cites, by short name:

| Name | Where it is written | Words |
|---|---|---|
| **Gardens** | `AGENTS.md` "Gardens"; `backlog/gardens/rebuild.md` "What is fixed" | "Tend moves from stations to gardens"; "There is no UI outside a garden's board"; "A station's tools and rules become a role" |
| **Dropped five** | `backlog/gardens/status.md`, "18 November: what the rebuild needs before the old version goes", 1 | "Dropped: Ogidoc; the file explorer ("100% useless"); the memory and disk checks around databases; the sample stations for authors; a rollback command apart from updates." |
| **No shapes** | same, 4 | "No mermaid and no diagrams made of shapes." |
| **No page script** | `status.md`, "18 November: the proposals, answered", 10 | "A Tendy's own script never runs on a page." |
| **Phone deferred** | `status.md`, Step 6, last list: "The phone's relay (the phone itself is deferred by your ruling)" | the phone app and its layouts wait; its relay is still to build |
| **Port whole** | the brief; memory note of 18 November | "porting all the features of our composer completely … specially when things are not part of the station -> garden migration. Like this and settings and others." |

A "Meant difference" written by a builder in `rebuild.md` is **not** a
ruling unless it quotes the person. The settings page's "its other
sections … have nothing behind them in `next/` and are left out"
(`rebuild.md:1260`) and the transcript's "Only the last 50 rows are shown.
No attachments, no steering a queued row, no slash or @ menus, no history
recall" (`rebuild.md:1259`) are builder limits, so those rows read
**missing** or **thinner**. The one meant difference this map accepts as
the person's is that a long conversation scrolls inside its region
(`rebuild.md:1259`, "that was a fault there, not a design"), because it
corrects the approved shell he saw.

---

## Part 1. The composer and the conversation

### Where each side lives

| | Old | New |
|---|---|---|
| Conversation state | `packages/renderer/src/chat/chat-session.ts` (1,800 lines): one controller per conversation over a stream of snapshot, progress and delta lines | `next/apps/app/src/conversation/transcript.ts` (43): re-reads the last page with `tendies.transcript` on every data change and every second while working |
| Sends | `chat/outgoing-messages.ts` (318), `chat/chat-draft.ts` (91) | `conversation/conversation.tsx:110-123`: one `tendies.say` call |
| Composer | `sessions/SessionSurface.tsx` (1,869), `packages/kit/src/chat.tsx` `Composer` (384-583), `ComposerFooter` (612-661) | `composer/composer.tsx` (112) |
| Rows | `sessions/Transcript.tsx` (863), `kit/src/chat.tsx` (`Trace`, `UserTurn`, `TurnCaption`, `OptionCard`) | `transcript/rows.tsx` (60), `turns.tsx` (26), `trace.tsx` (100), `transcript.tsx` (93) |
| Keys | `sessions/composer-keys.ts` (88) | `composer/keys.ts` (3 lines: Enter sends) |
| Old daemon port | `packages/protocol/src/client.ts:601-707` `TendChatPort`: `subscribe`, `transcript`, `agentInfo`, `programs`, `prompt` (message, attachments, delivery, invocationId, recall), `draft`, `fork`, `abort`, `withdraw`, `recall`, `steer`, `respond`, `configure` | `next/packages/protocol/src/procedures.ts:250-275`: `tendies.say` (`{tendy, words}`, `procedures.ts:139`), `tendies.transcript` (`{tendy, at}`, cursors exist, `transcript.ts:22-40`), `tendies.stop`, `tendies.resume`, `tendies.hosting`, `tendies.picks`, `tendies.pin`, `tendies.unpin`, `tendies.startOver` |
| What a row can be | `ChatEntry` (`chat-session.ts:42-75`): user (text, image count, sent turn with blocks and files, delivery, cut size, time), assistant (text parts, thinking parts, tools, aborted, error), said (letters), compaction (summary), restart, note (with program switch), receipt, tool-result; plus `LiveTail` (`77-82`) | `TranscriptRow` (`next/packages/protocol/src/transcript.ts:7-12`): person words, agent words, tool name and done/failed/blocked, mail (from, words), note (words, detail) |
| What the program tells the daemon | old adapters send text, thinking and tool deltas, usage, status line, chips, widgets, asks | `ProgramEvent` (`next/packages/programs/src/index.ts:178-191`): text deltas, item open/close, **usage** (input and output tokens), compacting, context reset, model refused, turn start/end, exit. No thinking, no tool input or output, no context size. The assembler keeps only agent words and a tool's name (`next/apps/daemon/src/turns/assembler.ts:4-7, 26-27`); usage goes nowhere |

### 1.1 Sending and delivery

| # | Behaviour (old) | Old code | Verdict | New code, and what differs |
|---|---|---|---|---|
| 1 | Enter sends, Shift+Enter is a new line, nothing happens while an input method is composing | `kit/src/chat.tsx:381-383`; `composer-keys.ts:26, 43-46` | carried | `composer/keys.ts:3`, `composer.tsx:77-81` |
| 2 | Your words stand as your own bubble the moment you press send, with a small clock under them while they travel | `chat-session.ts:1091-1117` (`outgoing.add`, `publishNow`); `kit/src/chat.tsx:281-286` | thinner | `conversation.tsx:110-123` waits for the call before clearing the box; nothing is drawn while the call is out; the bubble appears with the next transcript read (up to 1 s, `conversation/transcript.ts:17, 40`) |
| 3 | A send that fails for a passing reason is tried again at 1, 2, 4, 8, 15 s under one invocation id, so the program gets it once | `chat-session.ts:434, 1020-1069`; `outgoing-messages.ts` | missing | one call, no retry, no invocation id on `tendies.say` |
| 4 | A send that cannot go stands as "Not delivered" on its own row, with the reason, Retry and Delete | `kit/src/chat.tsx:262-275`; `SessionSurface.tsx:436-446` | thinner | "Not delivered: why" is one line under the box and the draft is kept (`composer.tsx:104-108`, `conversation.tsx:118-119`); no row, no Retry, no Delete |
| 5 | A send made while the program is busy (compacting, switching) or the page is configuring is held and goes when it is free | `chat-session.ts:1107-1116, 1145-1180` | carried | the daemon holds it (`apps/daemon/src/turns/index.ts:28-30, 400-419`: held for stopped, stopping, compacting, switching) |
| 6 | You choose how words go in while a run is live: Enter steers into the run, ⌘↵ or Tab queues them as a follow-up | `composer-keys.ts:43-50`; `SessionSurface.tsx:873, 891` | thinner | the daemon decides (`turns/index.ts:217-218`: steer if the program can, else queue); there is no way to queue on purpose. No ruling of the person's found for this; the line "Steer or queue is the daemon's choice" is in `composer-proposal.md`, written by the builder |
| 7 | A queued message shows "Queued…" or "Steering…" under it | `kit/src/chat.tsx:287-295` | thinner | "Queued…" only (`transcript/turns.tsx:18-22`) |
| 8 | "Steer now" on a queued message pushes it into the live run | `Transcript.tsx:557-567`; `chat-session.ts:1673-1682` (`port.steer`) | missing | |
| 9 | Take back one queued message | `chat-session.ts:1119-1129` (`port.withdraw`) | missing | only Stop takes back, and takes everything |
| 10 | Stop ends the turn; words the program had not taken come back into the box | `SessionSurface.tsx:372-386`; `chat-session.ts:1131-1141` | carried | `conversation/stop.ts:22-57`, `conversation.tsx:152-161` |
| 11 | If the box was not empty, taken-back words wait in a "Taken back: … Restore" line instead of overwriting it | `SessionSurface.tsx:378-383, 464-471, 1720` | thinner | they are joined in front of the draft (`conversation.tsx:44, 157`) |
| 12 | "Stopping…", then "Still stopping…" after 5 s | `SessionSurface.tsx:542-551, 1698-1699` | carried | `stop.ts:9, 32-36`; `composer.tsx:65-69` |
| 13 | Escape anywhere in the conversation stops a live run | `SessionSurface.tsx:1520-1525`; `composer-keys.ts:41` | carried | `conversation.tsx:169-173` |
| 14 | Words to a resting conversation wake it | `SessionSurface.tsx:861-866` (`wakes: true`) | carried | the daemon launches a Tendy with no run on words (`rebuild.md:1230`) |
| 15 | A "Revive" press under a resting conversation | `SessionSurface.tsx:1342-1351, 1674-1680` | thinner | no press; sending words is the only way |
| 16 | "Continue" press (empty box, idle, program offers it) carries on an interrupted turn | `SessionSurface.tsx:500-516`; `kit/src/chat.tsx:487-491` | thinner | the daemon has `tendies.resume` (`procedures.ts:267`); the composer has no press for it |
| 17 | Sending words while the program waits on its own question cancels that question | `SessionSurface.tsx:876, 938` | ruled | Gardens: asks are answered on the board's needs-you region (`rebuild.md:1243, 1343`). Whether a program's own question (Claude Code's or Pi's) reaches that region is not settled; see the end |
| 18 | The board's state and selection ride along with a send ("Board state" chip, "N selected · rides along") | `SessionSurface.tsx:830-847, 1265-1274, 1575-1582`; `Transcript.tsx:351-357` | ruled | Gardens: a station board's delta in the prompt is replaced by a Tendy reading its garden board through the `board` tool and `boards.look` (`procedures.ts:237`), which exist |
| 19 | A station's `attach()` adds a prompt block to every send | `SessionSurface.tsx:833`; `chat/prompt-blocks.ts` | ruled | Gardens: station hook; a role's guidance replaces it, which exists |
| 20 | A long message is sent as a file, and the box says so first ("This will be sent as an attachment.") | `SessionSurface.tsx:840-843, 1721` | missing | |
| 21 | Files with no words go with "Please inspect the attached files." | `outgoing-messages.ts:70-73` | missing | |

### 1.2 The input: drafts, stash, history, menus

| # | Behaviour (old) | Old code | Verdict | New code, and what differs |
|---|---|---|---|---|
| 22 | The draft is kept by the daemon, saved 350 ms after typing stops, so it survives a reload and follows you to another device | `chat/chat-draft.ts:1-91`; `chat-session.ts:1008-1018`; `TendChatPort.draft` | thinner | kept in the page per Tendy (`conversation.tsx:26-28, 188`); a reload loses it (`rebuild.md:1259`). Where to keep it is an open question to the person (`composer-proposal.md`, "Yours to settle" 1) |
| 23 | ⌘S stashes the draft; ⌘S on an empty box brings the latest back; stashed drafts are chips you restore or discard; kept per conversation across reloads | `sessions/stash.ts`; `SessionSurface.tsx:201-213, 1134-1139, 1835-1844` | missing | |
| 24 | ↑ at the start of the box walks back through what you sent; ↓ at the end walks forward to the draft you had | `composer-keys.ts:37-40, 77-92`; `SessionSurface.tsx:1115-1123`; the daemon's `sent` list (`chat-session.ts:786-788, 825-842`) | missing | |
| 25 | Placeholder "Answer, or steer…" when the Tendy needs you, else "Message…" | `sessions/placeholder.ts` | carried | `composer/placeholder.ts` |
| 26 | `/` opens a menu of the program's commands and Tend's own (/fork, /compact, /model, /effort, /reload); starts-with first, then contains, eight rows; Tab or Enter completes, Esc dismisses | `SessionSurface.tsx:92-97, 1018-1032, 1085-1103, 1317-1341`; `composer-keys.ts:53-57` | missing | |
| 27 | Under that menu, one line says which skills the program registered from Tend and which it found itself | `sessions/guidance-facts.ts`; `SessionSurface.tsx:1334-1338` | missing | |
| 28 | `@` opens a menu of other conversations by call sign then name; Tab or Enter puts `@name ` in | `composer-keys.ts:59-75`; `SessionSurface.tsx:1033-1045, 1066-1084, 1301-1316` | missing | |
| 29 | A Tendy's name or id written in a reply is a link that opens it (⌘ opens a tab) | `chat/chat-session-refs.tsx` | missing | |
| 30 | ⌥↑ and ⌥↓ step the effort level | `composer-keys.ts:30-35`; `SessionSurface.tsx:1001-1006` | missing | |

### 1.3 Pasting, dropping and attachments

| # | Behaviour (old) | Old code | Verdict | New code, and what differs |
|---|---|---|---|---|
| 31 | The paperclip opens a file picker | `SessionSurface.tsx:1683-1692, 1769` | missing | the press says "Attaching files is not in this version of Tend yet" (`conversation.tsx:30-32, 213`) |
| 32 | Pasting a file or image attaches it | `SessionSurface.tsx:1149-1154`; `attachments.ts` `pastedFiles` | missing | |
| 33 | Dropping files on the conversation attaches them, with a "Drop to attach" overlay | `sessions/file-drop.ts`; `SessionSurface.tsx:1527-1536` | missing | |
| 34 | Limits: four images, eight files, images under 8 MiB, no empty file; each refusal said in words | `sessions/attachments.ts:3-48`; `SessionSurface.tsx:243-256` | missing | |
| 35 | A file is uploaded to the machine the conversation runs on and removed there when you take it off | `SessionSurface.tsx:215-284`; `TendMachineFilesPort` | missing | |
| 36 | Chips in the box: name and size, with ×; "attaching…" while one uploads | `SessionSurface.tsx:1808-1834` | missing | |
| 37 | Send while files still upload: the message stands at once, each file shows attaching, attached or failed, with Retry, Send without it, Delete | `sessions/attaching-send.ts`; `SessionSurface.tsx:741-791, 935-943`; `Transcript.tsx:569-593` | missing | |
| 38 | A sent message shows its files as chips, its image count, and blocks you can open | `Transcript.tsx:345-403` | missing | |
| 39 | Files taken back by Stop come back into the box | `SessionSurface.tsx:376-381, 492-499` | missing | |

### 1.4 Files a Tendy hands over, and links to files

| # | Behaviour (old) | Old code | Verdict | New code |
|---|---|---|---|---|
| 40 | A `files.give` call shows as a card for the file handed to you | `Transcript.tsx:186-190, 304-305` (`GivenFileCard`) | missing | |
| 41 | A downloads shelf: what was handed over, read again every 0.5 s while one downloads; open, download again, retry | `sessions/downloads.tsx`; `TendDownloadsPort` | missing | |
| 42 | A file path or `file:` link in a reply (with `:line`) opens on the machine the Tendy runs on, through its ssh host | `chat/chat-markdown-links.ts:27-111, 175-197`; `platform/machine-file-links.ts` | missing | `transcript/markdown-links.ts` (79 lines) reads web links only |

### 1.5 Program, model and effort; catalogs; pins; usage; accounts

| # | Behaviour (old) | Old code | Verdict | New code, and what differs |
|---|---|---|---|---|
| 43 | A press in the composer names the model (short name) and effort | `kit/src/chat.tsx:545-561`; `names.ts` `shortModel` | carried | `composer.tsx:35-58` names program · model · effort |
| 44 | One picker for program and model: a tab per program, live models of the running one, other programs' catalogs, search by name | `sessions/combined-model-picker.tsx`; `model-menu.tsx` | thinner | `kit/route-picker.tsx` groups program, model, effort and ladders; no search (no query in the file) |
| 45 | Switching program mid-conversation carries the conversation | `chat-session.ts:1703-1748`; `combined-model-picker.tsx` | carried | hand-off on a move to another program (`turns/hand-off.ts`; `status.md` Step 6 boxes checked) |
| 46 | Switching model in place | `SessionSurface.tsx:1008-1011` | carried | a picked route is a pin (`conversation.tsx:144-149`); the run keeps a model the program switches in place (`rebuild.md:1367`) |
| 47 | An effort menu or slider with the program's own levels | `SessionSurface.tsx:996-1007, 1291-1292` | carried | effort group in the route picker (`route-picker.tsx:90-100`) |
| 48 | Catalogs read again every 30 s (5 s while resting); "Catalog updated … UTC · may be stale" | `SessionSurface.tsx:552-578, 1276-1279`; `use-program-catalogs.ts` | thinner | the daemon keeps each program's models (`status.md` Step 6, "Tend asks each listed program for its models"); the picker says "Not asked for its models yet" but not how old a catalog is |
| 49 | Models you picked lately lead the list | `SessionSurface.tsx:1009, 1280-1287` (`client.composer.recent`) | missing | |
| 50 | Set the station's default model from the picker | `SessionSurface.tsx:1012-1016, 1468` | ruled | Gardens: a default is a garden setting (ladders and programs on the settings page, `settings/ladders.tsx`, `programs.tsx`), which exist |
| 51 | Pin to a ladder and Unpin | `sessions/pin-control.tsx` | carried | `conversation.tsx:137-149` with `tendies.pin` and `tendies.unpin` |
| 52 | "Model changes apply to the next turn" while busy | `combined-model-picker.tsx` (catalogNote) | missing | |
| 53 | Accounts and usage limit: when a limit resets, in your time zone, on the print line | `kit/src/usage-limit.tsx`; `ComposerFooter` (`kit/src/chat.tsx:657`) | missing | the `models` second half (accounts, spent accounts) is not started (`status.md`, "Not started") |

### 1.6 The print line

| # | Behaviour (old) | Old code | Verdict | New code |
|---|---|---|---|---|
| 54 | The program's own facts under the box (context %, tokens), kept through a short gap | `sessions/print-line.ts`; `chat-session.ts:1286-1289` | missing | the line is drawn empty (`composer.tsx:109`) |
| 55 | Output rate "N tok/s" of the last reply | `print-line.ts:5-6`; `chat-session.ts:337-340, 790` | missing | |
| 56 | The program's status line | `chat-session.ts:1282-1285` | missing | |
| 57 | The working leaf names what the program is busy with ("compacting") | `SessionSurface.tsx:1257-1259` | thinner | always "working" (`conversation.tsx:180-184`) |

### 1.7 Streaming

| # | Behaviour (old) | Old code | Verdict | New code |
|---|---|---|---|---|
| 58 | A reply's words paint as the program writes them (open, append, close per part) | `chat-session.ts:885-964`; `Transcript.tsx:549-555` | missing | words arrive whole (`rebuild.md:1259`); the daemon has the deltas (`assembler.ts:46`) but sends none |
| 59 | Thinking paints as it is written, marked open | `chat-session.ts:542-557, 932-934` | missing | |
| 60 | A tool shows as running with its partial output while it runs | `chat-session.ts:874-883, 919-931` | missing | |
| 61 | Paint budget: past a byte or tool limit the live tail stops and says "Live output was interrupted. Waiting for the completed message." | `chat-session.ts:865-872, 885-894`; `SessionSurface.tsx:1656` | missing | |
| 62 | One stream per conversation with a hello (build check), numbered progress lines, a gap re-read and a new incarnation reset | `chat/chat-stream.ts`; `chat-session.ts:1438-1511, 844-863` | thinner | the page re-reads the last 50 rows on every data change and every second while working (`conversation/transcript.ts:37-40`) |
| 63 | The stream redials after 250 ms … 15 s and says "lost" after a sustained absence | `chat-session.ts:432, 1490-1505` | thinner | the whole page redials at 1, 2, 4, 8, 15 s and says so under the board (`garden-app.tsx`, `rebuild.md:1281`) |
| 64 | A conversation left in the background is kept warm for five minutes | `use-chat.ts:35` | missing | |

### 1.8 Rows and parts

| # | Behaviour (old) | Old code | Verdict | New code, and what differs |
|---|---|---|---|---|
| 65 | Your words in a bubble on the right, links live | `kit/src/chat.tsx:190-244` | carried | `transcript/turns.tsx:13-25`, `rows.tsx:17-25` |
| 66 | A pencil on hover over your message: edit it and go back to that point (the conversation rewinds there, the box holds the words, later sends wait) with "Restoring earlier message…" | `SessionSurface.tsx:387-431, 954-968, 1700-1701`; `kit/src/chat.tsx:221-230`; `configure({setting:"fork"})` | missing | the 18 November fork ruling is a new Tendy from a Tendy (`status.md`, "the proposals, answered" 4-6), not this |
| 67 | `/fork` lists earlier messages to go back to, arrows and Enter | `SessionSurface.tsx:950-953, 969-975, 1047-1065, 1293-1300` | missing | |
| 68 | An agent's words as markdown | `Transcript.tsx:462` | carried | `rows.tsx:40-41` |
| 69 | Thinking, folded under "Thinking" | `Transcript.tsx:334-343` | missing | |
| 70 | A tool row: its name, call id, "running" or "failed", opening to arguments, result, progress, details, "Original tool data", "Open original call", "Open original result" | `Transcript.tsx:274-332` | thinner | name and done, failed or blocked; nothing opens (`rows.tsx:42-50`; `rebuild.md:1259`) |
| 71 | Tool output read into code and JSON blocks, capped by rows | `kit/src/tool-output.ts` | missing | |
| 72 | A diff in a tool shows numbered lines; you can note a line; notes gather in "Review notes" and "Add notes to draft" (16 KiB) | `chat/DiffAnnotation.tsx`; `SessionSurface.tsx:611-624, 712-733, 1702-1715` | missing | |
| 73 | A Tendy's message to another shows as "Message to X" with its first line | `Transcript.tsx:157-168, 308-309` | missing | |
| 74 | A program's own subagent is one row named for it | old adapter rows | carried | `assembler.ts:16-24` |
| 75 | Mail from another Tendy folded to "Message from X" and its first line, opened on press | `Transcript.tsx:100-113` | carried | `rows.tsx:27-34` |
| 76 | Board comments and replies arriving as letters show the board and where on it | `Transcript.tsx:56-87, 114-136` | thinner | they arrive as mail words; no board name or place drawn (see "not settled") |
| 77 | Where a letter came from (its stamp) under it | `Transcript.tsx:47-53, 103-104` | missing | |
| 78 | A letter still waiting shows "waiting" and "Steer now" | `Transcript.tsx:100-102, 557-561` | missing | |
| 79 | Opening a conversation from a notice scrolls to that letter and opens it, loading earlier pages if needed | `sessions/mail-aim.ts`; `SessionSurface.tsx:1361-1374` | missing | |
| 80 | System notes | `Transcript.tsx:533-537` | carried | `rows.tsx:53-58` |
| 81 | A program switch drawn as old program and model → new program, with its caveats | `Transcript.tsx:518-531` | thinner | a note in words (`turns/hand-off.ts`) |
| 82 | "compacted context" divider that opens to the summary | `Transcript.tsx:431-445` | missing | |
| 83 | "started over" divider | `Transcript.tsx:512-517` | thinner | a note row (`tendies.startOver`) |
| 84 | "aborted" or the error under an agent turn | `Transcript.tsx:499-505` | thinner | a Stop leaves a "Stopped." note (`rebuild.md:1236`); a program error has no place on an agent row |
| 85 | A cut row says "+N lines — show the rest" and reads the rest; a very large one opens "the full content" in a paged dialog | `Transcript.tsx:214-252`; `sessions/ConversationDetail.tsx`; `chat-session.ts:1513-1565` | missing | |
| 86 | "Waiting for an agent: free again at …" and "Tend stopped during this turn. The agent picks it up when it is back, or answers you first if you write." | `SessionSurface.tsx:1657-1658` | thinner | the daemon revives a cut-off turn (`rebuild.md:1294`); the page says nothing |
| 87 | Skeleton rows while the first read is out | `kit/src/conversation.tsx:206` | carried | `transcript/transcript.tsx:12-21` |
| 88 | Banners: "The agent exited (code) reason", "This conversation left the board", "The connection dropped — reconnecting" with Retry | `SessionSurface.tsx:1537-1545` | thinner | the page-level line when the daemon is gone; nothing for an exited program |
| 89 | "Machine away" banner in the conversation, with a way to reach it | `shell/machine-out-of-reach.tsx`; `SessionSurface.tsx:1546-1548` | thinner | "N messages wait for the link to X" (`conversation.tsx:56-67`); no banner with the cause in the conversation |
| 90 | Notices as toasts, four at most | `SessionSurface.tsx:178-199, 1795-1797` | carried | the notice strip (`kit/refusal.tsx`) |

### 1.9 Compaction, switching, start over

| # | Behaviour (old) | Old code | Verdict | New code |
|---|---|---|---|---|
| 91 | `/compact`: the program compacts on request, the leaf says "compacting", sends wait | `SessionSurface.tsx:976-979`; `chat-session.ts:1703-1711, 1754-1759` | missing | `status.md` Step 6: "Compaction on request" open |
| 92 | `/reload`: the program reloads its extensions | `chat-session.ts:1621-1648` | missing | |
| 93 | Start over | `TendSessionVerbsPort.restart` | carried | `tendies.startOver` from the row's menu (`rebuild.md:1244`) |

### 1.10 Scrolling, following, history

| # | Behaviour (old) | Old code | Verdict | New code |
|---|---|---|---|---|
| 94 | Follows the newest row unless you scrolled up more than 48 px | `SessionSurface.tsx:661-671, 1606-1610` | carried | `transcript/transcript.tsx:66-83` |
| 95 | Keeps your place when earlier rows come in above | `SessionSurface.tsx:653-669` | missing | |
| 96 | Shows 200 rows at a time from the last compaction; "show N earlier · M above", "Show newer loaded messages", "Jump to latest" | `SessionSurface.tsx:90, 144-160, 1623-1627, 1651-1654` | missing | |
| 97 | "Load earlier messages", "Load newer messages", "Load messages in this gap" from the daemon | `SessionSurface.tsx:1628, 1646, 1655`; `chat-session.ts:1570-1595` | missing | the daemon pages by cursor (`turns/transcript.ts:8, 26-29`) but the page always asks for the last 50 |
| 98 | Rows on screen are kept when memory is trimmed | `SessionSurface.tsx:643-652` | missing | |
| 99 | Each turn under its time: the hour today, the day otherwise | `sessions/turn-time.ts` | carried | `transcript/turn-time.ts` |

### 1.11 Markdown and links

| # | Behaviour (old) | Old code | Verdict | New code |
|---|---|---|---|---|
| 100 | Headings, lists, quotes, code, tables with alignment | `chat/chat-markdown*.ts(x)` | carried | `transcript/markdown*.ts(x)` (copied) |
| 101 | Web links found in prose | `chat-markdown-links.ts:113-197` | carried | `transcript/markdown-links.ts` |

### 1.12 Widgets and slots

| # | Behaviour (old) | Old code | Verdict | New code |
|---|---|---|---|---|
| 102 | A program's widgets above or below the box, each folded under its heading; too large ones open in full | `sessions/ConversationWidgets.tsx`; `SessionSurface.tsx:1496-1506, 1775` | missing | |
| 103 | Slots a context draws into above the transcript and above the box, which you can hide ("Details") | `SessionSurface.tsx:296-297, 1595, 1697, 1849-1869` | thinner | one slot above the box (`conversation.tsx:178`); none above the transcript; no hide |
| 104 | A station's own conversation parts (footer, tool rows, widgets) replace Tend's | `kit/src/conversation.tsx:72-176`; `SessionSurface.tsx:325-326` | ruled | No page script: "A Tendy's own script never runs on a page." |
| 105 | Current data too large for the view: a line with "Open draft", "Open queue"; controls wait | `SessionSurface.tsx:1619-1622, 1723` | missing | |

### 1.13 Keyboard and phone

| # | Behaviour (old) | Old code | Verdict | New code |
|---|---|---|---|---|
| 106 | Arrows move between option cards; A B C jumps; Enter answers | `Transcript.tsx:631-640`; `SessionSurface.tsx:1382-1393` | ruled | Gardens: answered on the needs-you region (`next/apps/app/src/regions`) |
| 107 | Phone composer, drawer pulled down to hide, "N new" chip | `kit/src/chat.tsx:493-535`; `SessionSurface.tsx:1549-1591` | ruled | Phone deferred |
| 108 | Edit pencil and steer only when the conversation is in step | `SessionSurface.tsx:1636` | missing | (follows 66) |

---

## Part 2. Settings

Old: `packages/renderer/src/shell/SettingsPage.tsx` (sections at `29-38`),
with `AgentSettings.tsx`, `AccountSettings.tsx`, `CredentialSettings.tsx`,
`UpdateSettings.tsx`, `PhoneSettings.tsx`, `ProxiedServerSettings.tsx`,
`checks-off.tsx`, `packages/kit/src/station-settings.tsx`. New:
`next/apps/app/src/settings/` (sections: Appearance, Home, one per Tendy;
`settings-page.tsx:20-29, 66`), daemon `next/apps/daemon/src/settings`,
`settings.list`, `settings.write`, `settings.secret`, `tendies.settings`.

| # | Section · control (old) | Old code | Verdict | New code, and what differs |
|---|---|---|---|---|
| S1 | Section list on the left, one shown at a time, the page 560 px wide | `SettingsPage.tsx:942-971` | carried | `settings-page.tsx:91-116` |
| S2 | Phone: a list of sections with a fact beside each, then one section | `SettingsPage.tsx:457-466, 902-940` | ruled | Phone deferred |
| S3 | ⌘, opens settings | `SettingsPage.tsx:178` | missing | a gear beside Jump opens it (`shell/shell.tsx:48, 111`) |
| S4 | A save failure shows as a banner over the section | `SettingsPage.tsx:428-443, 966` | thinner | each row shows its own refusal (`declared.tsx`); no section banner |
| S5 | Updates: see the version, check, download, install and restart | `UpdateSettings.tsx`; `platform/updates.ts` | missing | `status.md` Step 6 "The app updates itself" open |
| S6 | Appearance: Light, Dark, System | `SettingsPage.tsx:40-44, 471-476` | thinner | carried, but kept per browser, not as the person's setting in the daemon (`rebuild.md:1260`), so the Mac and the phone do not share it |
| S7 | Stations: the stations folder, with path suggestions | `SettingsPage.tsx:477-503`; `PathField.tsx` | ruled | Gardens: roles are loaded from the code folder; no folder setting is needed |
| S8 | Stations: shipped and discovered stations with reload, configure, customize, restart, send home, release, history | `SettingsPage.tsx:504-697`; `client.ts` station verbs | ruled | Gardens: roles and templates. `templates.list`/`templates.write` exist in the daemon (`procedures.ts:246-247`); no page lists roles or templates yet |
| S9 | Stations: a new station from a template, earlier copies, prepare or recover source | `SettingsPage.tsx:698-808` | ruled | Gardens and Dropped five ("the sample stations for authors") |
| S10 | A station's own settings drawn from its schema (text, select, toggle, JSON) | `kit/src/station-settings.tsx` | ruled | Gardens: a garden's declared settings, drawn by control (`declared.tsx:168-171, 251-254`), which exist, read upward with "chosen here", "from", "default", "Use what is above", "Use the default" |
| S11 | Agents · Checks: Safety checks on or off per station, "off since", "Checking every call" | `checks-off.tsx` | ruled | Gardens: `gate.safety` and the rules file are garden settings (`rebuild.md:1229, 1119`), which exist |
| S12 | Agents: which agent each station runs ("Serves", "Every other station") | `AgentSettings.tsx:322-330` | ruled | Gardens: ladders serve roles ("Every other role", `ladders.tsx:104-116`), which exist |
| S13 | Agents: ladders, their fallbacks in order (add, move up, move down, remove), a refusal fallback | `AgentSettings.tsx:410-512` | carried | `settings/ladders.tsx` (a ladder is a list setting) |
| S14 | Agents: what to do near a limit ("Stay until the limit is spent", "Write a handoff, then move"), when it resets ("Go back when the limit resets", "Stay on the fallback"), after a refusal ("Go back on the next message", "Stay on the refusal fallback"), compaction policy | `AgentSettings.tsx:41-51, 336-380` | missing | |
| S15 | Agents: a preview of the model, effort and launch a choice gives | `AgentSettings.tsx:96-134` | missing | |
| S16 | Agents: a default agent for every station, with its own fallbacks | `AgentSettings.tsx:484-512` | ruled | Gardens: a garden setting read upward, which exists |
| S17 | Accounts: each program's accounts on each machine; add, remove | `AccountSettings.tsx:296-340` | missing | `status.md` "`models`, second half: sign-in, Pi's catalog, trying a spent account again" not started |
| S18 | Accounts: sign in (open the page, paste the code, "Checking the code…", "Start over") | `AccountSettings.tsx:139-230` | missing | same |
| S19 | Accounts: try an account now; a daily budget reset at HH:MM in a time zone | `AccountSettings.tsx:170-290` | missing | same |
| S20 | Credentials: every credential a station declares, entered or not, enter or replace | `CredentialSettings.tsx:81-143` | carried | secrets in declared settings: given or not, enter, replace, clear (`settings/secret-entry.tsx`; `rebuild.md:1238`) |
| S21 | Credentials: each machine's agent sign-ins, and "Its settings appear when it answers." | `CredentialSettings.tsx:148-182` | missing | |
| S22 | Proxied MCP servers: sign in, sign in again, sign out, remove, paste the address the sign-in landed on | `ProxiedServerSettings.tsx` | missing | |
| S23 | Connections: allow connections, show a pairing QR, scan one, list paired devices and revoke, machine phone grants, new key | `PhoneSettings.tsx` | ruled | Phone deferred |
| S24 | Connections: the relay address | `PhoneSettings.tsx:350-360` | missing | `status.md` Step 6 "The phone's relay" open |
| S25 | Machines: each machine with its stations, their standing, a station declared elsewhere, Release | `SettingsPage.tsx:826-875` | ruled | Gardens: `machines.linked` on Home and each link's state (`rebuild.md:1237`; `machines.links`, `machines.press`), which exist |
| S26 | Keyboard: every shortcut, grouped (Shell, Session, Sheet, Composer) | `SettingsPage.tsx:161-232, 877-898` | missing | left out by the builder (`rebuild.md:1260`); not a ruling |
| S27 | An edit shows at once and stays until the daemon agrees | `SettingsPage.tsx:49-58, 427-443` | carried | `declared.tsx` ("an edit shown until the list read back agrees", `rebuild.md:1238`) |

Rebuild only, not in the old page: the list of programs (`settings/programs.tsx`, ruled 18 November "Programs are totally configurable"), a section per Tendy, "Last heard" for the other machine.

---

## Part 3. Everything else the app does

| # | Feature (old) | Old code | Station → garden? | Verdict | New code, and what differs |
|---|---|---|---|---|---|
| E1 | ⌘K palette: jump to anything, actions with `>`, Recent, archived | `shell/CommandPalette.tsx`, `palette-index.ts`, `search-match.ts` | no | thinner | `palette/palette.tsx` (`rebuild.md:1249`): Recent is lost on reload (old kept it in the daemon, `TendPaletteHistoryPort`); no "open beside", no previews, no printed shortcuts |
| E2 | Sidebar of stations and their sessions, card order, peek, ⌘B to hide | `shell/Sidebar.tsx`, `sidebar-model.ts`, `card-order.ts`, `rail-peek.ts` | yes | ruled | the gardens and Tendies tree (`shell/shell.tsx:88`), which exists. ⌘B is missing |
| E3 | Tabs: open, close ⌘W, next and previous ⌘⇧] ⌘⇧[, restored after a reload | `shell/tab-id.ts`, `history.ts`, `restore-session.ts` | no | thinner | `shell/tabs.ts`, `kit/tab.tsx`: tabs exist; no keys for them |
| E4 | Back and forward ⌘[ ⌘] | `shell/history.ts`, `station-history-menu.tsx` | no | missing | |
| E5 | Panes: split right ⌘\, split down ⌘⇧\, focus pane ⌘1…9, drag a conversation into a pane, open beside ⌘↵ | `shell/PaneTree.tsx`, `use-pane-drag.ts`, `drag-target.ts`, `boards/use-pane-places.ts` | no | missing | |
| E6 | A board in a window of its own | `app/DetachedBoardWindow.tsx`, `boards/own-window*.ts` | no | missing | |
| E7 | Terminals: attach to a conversation's terminal, typed input, resize, colours cleaned | `platform/TerminalAttachmentPanel.tsx`, `terminal-attachment.ts`, `shell/ansi-background-sanitizer.ts` | no | missing | `status.md` Step 6 "Terminals" open |
| E8 | The desk: file explorer | `kit/src/desk*.tsx`, `boards/DeskStage.tsx` | no | ruled | Dropped five: "the file explorer ("100% useless")" |
| E9 | The desk: a file editor, code and markdown previews | `kit/src/file-editor*.tsx`, `code-preview.tsx`, `markdown-preview.tsx` | no | missing | not settled whether the explorer ruling covers the editor; see the end |
| E10 | Attachments and downloads | Part 1, rows 31-42 | no | missing | `status.md` Step 6 "Attachments and files given to a Tendy" open |
| E11 | Desktop notifications when a conversation asks you | `platform/ask-notifier.ts`, `shell/AskNotices.tsx` | no | missing | `status.md` Step 6 "Notifications on the desktop" open |
| E12 | The questions page: every open ask on every machine, filtered | `shell/QuestionsPage.tsx`, `use-open-asks.ts`, `questions-filter.ts` | yes | ruled | Gardens: the needs-you region (`rebuild.md:1243`), which exists |
| E13 | Updates: the app updates itself | `platform/updates.ts`, `UpdateSettings.tsx` | no | missing | |
| E14 | Pairing and the phone | `shell/PairingScreen.tsx`, `pairing.ts`, `client/phone-*.ts`, `use-phone-credential.ts` | no | ruled | Phone deferred; the relay is missing (S24) |
| E15 | Accounts and usage: accounts, sign-in, spent accounts tried again, usage limits | `AccountSettings.tsx`, `shell/signed-out-accounts.ts`, `kit/src/usage-limit.tsx` | no | missing | |
| E16 | Credentials and secrets entered from the app | `CredentialSettings.tsx`, `kit/src/secret-field.tsx` | no | carried | secret rows on the settings page |
| E17 | Sign-in asks (gcloud, a secret with a link to open, followed through after you answer) | `platform/google-cloud-authentication.ts`, `kit/src/ask-follow-through.ts`, `SessionSurface.tsx:708-709` | no | missing | `status.md` Step 5 "A tool raises a secret or sign-in ask" open |
| E18 | Machines: reach, "out of reach" with the cause, redial | `shell/machine-reach.ts`, `machine-out-of-reach.tsx`, `machine-recovery.tsx` | no | thinner | link states in settings; R-669 "a machine out of reach for ten minutes shows a banner with the cause and a retry" is listed to carry (`rebuild.md:297`); the conversation shows only messages waiting |
| E19 | Tunnels | `examples/stations/brian/lib` | no | carried | the `tunnels` tool (`rebuild.md:1179, 1208`); no page |
| E20 | Proxied MCP servers | `ProxiedServerSettings.tsx` | no | missing | |
| E21 | Saved code | `apps/daemon/src` saved code | no | missing | `status.md` Step 6 "Saved code" open |
| E22 | Board pages a Tendy writes, markdown and html | `boards/page-document.tsx`, `page-bridge*.ts` | no | carried | `rebuild.md:1285-1286` |
| E23 | A Tendy looks at its own page as a picture | `boards/page-capture.ts`, `page-picture.ts` | no | missing | `status.md` Step 6 open |
| E24 | Drawing on the board: pen, shapes, mermaid, sheet tools | `boards/pen.ts`, `BoardCanvas.tsx`, `MermaidEditor.tsx`, `sheet/` | no | ruled | No shapes. Freehand pen: see the end |
| E25 | Comments on a board: drafts, send, reply, resolve, clear resolved, history | `boards/BoardComments.tsx`, `comment-outbox*.ts` | no | thinner | `comments/` (`rebuild.md:1279`); "Clear resolved" and resolved history are Step 5 open boxes; drafts are lost on reload |
| E26 | The archive: search, restore, delete, clear all, grouping, machine on a row | `shell/ArchivePage.tsx`, `use-archive.ts` | no | thinner | `archive/archive-page.tsx`: no Clear all, no grouping, no machine; and you cannot read an ended Tendy's conversation (`rebuild.md:1247`) |
| E27 | Rename | `shell/RenameSessionDialog.tsx` | no | carried | `rename/rename.tsx` |
| E28 | Leaving: an archived conversation and everything under it disappear at once, and come back if Tend refuses | `sessions/leaving.ts` | no | not settled | see the end |
| E29 | Window chrome: traffic lights placed for ⌘ zoom, window visibility | `shell/window-chrome.ts`, `platform/main-window-visibility.ts`; `apps/desktop` | no | missing | "The native shell pointed at the new wire" not started (`status.md`) |
| E30 | Keyboard shortcuts across the app | `SettingsPage.tsx:161-232`; `shell/keys.ts` | no | thinner | only ⌘K or Ctrl+K (`garden-app.tsx:147`), Escape, Enter, and comment mode's N and ⌘↵ |
| E31 | Appearance | `platform/appearance.ts` | no | thinner | S6 |
| E32 | First run: the opening screen, Home, a new station request | `shell/Opening.tsx`, `HomePage.tsx`, `new-station-request.ts` | partly | missing | the set-up flow (where Home runs, programs found) is Step 5 open |
| E33 | The page comes back by itself after losing the daemon | `client/installation-client.ts`, `shell/live.tsx` | no | carried | `rebuild.md:1281` |
| E34 | Diagnostics a person can see | `apps/daemon/src/diagnostics/log-groups.ts` read in the app | no | missing | "A page that shows a daemon's health and log" not started |
| E35 | Station pages, station views, isolated views, command center, station notices, station requests | `shell/StationPage.tsx`, `DefaultStationView.tsx`, `stations/`, `StationCommandCenter.tsx`, `station-notices.ts`, `request-rows.ts` | yes | ruled | Gardens: boards, regions, roles (`next/apps/app/src/board`, `regions`), which exist; No page script for isolated views |
| E36 | Spawn a Tendy | `app/SpawnTendyDialog.tsx` | yes | ruled | `spawn/spawn.tsx`, which exists |
| E37 | Presence on a board | `boards/presence.ts` | no | carried | `boards.presence` (`procedures.ts:236`) |
| E38 | Board filters | `boards/` filters, `TendPageFiltersPort` | no | carried | `boards.saveFilter`, `boards.filter` (`procedures.ts:233-234`) |
| E39 | Ogidoc | `apps/daemon` Ogidoc | no | ruled | Dropped five |
| E40 | Scheduled Slack messages | old station lib | no | missing | `status.md` Step 6 open |
| E41 | Opening a link outside, copying to the clipboard | `platform/external-links.ts`, `clipboard.ts` | no | carried | `WordsContext` outside (`conversation.tsx:164`) |
| E42 | A desktop window of its own and a launch agent | `apps/desktop`, `native/tend-shell` | no | missing | Step 5 open |

---

## Part 4. What the port needs

### 4.1 The house rules a moved file must meet

From `.cache/step2-common.md` and `tooling/check-next.ts`:

- `next/` imports nothing outside `next/` (`check-next.ts:98-107`). A moved
  file's imports of `protocol/src/client`, `kit/src/*` or `tend/src` are
  rewritten onto `next/packages/protocol`, `next/apps/app/src/kit`.
- The word "station" appears nowhere in `next/`, in code or tsconfig
  (`check-next.ts:30-31`), and the brief adds "session" (except an outside
  program's own field). `sessionId`, `SessionSurface`, `chatSessionRefs`,
  `station.presentation` are renamed or dropped.
- Only `packages/programs/src/adapters.ts` imports an adapter
  (`check-next.ts:35-37, 104`).
- IO is injected. `stash.ts` reads `window.localStorage`, `chat-draft.ts`
  arms timers, `chat-session.ts` reads `requestAnimationFrame`, `Date`, and
  `new Date(timers.now())`; each takes a port bound in `main.tsx`, and
  tests use the manual clock of `next/packages/world/src/fake.ts`.
- Required fields and unions, no optional field with a default. The old
  shapes are full of them: `ChatModel.history?`, `contentRefs?`,
  `ToolCallView.hasCall?`, `callCompleteness?` (`chat-session.ts:21-40,
  96-128`), `ChatControllerOptions.reconnectDelayMs?`. They become unions
  (`{ kind: "loaded" } | { kind: "cut" }` and so on).
- No comment that explains code, no nested ternary, no `continue`.
  `SessionSurface.tsx` has many nested ternaries (`1279`, `1474`,
  `1539-1543`) and doc comments (`kit/src/chat.tsx:183-189`).
- Tests through the interface, fakes only at the world's edge, no mocks.
  The old tests (`chat-session.test.ts`, 2,670 lines;
  `SessionSurface.test.tsx`, 3,911) name the behaviours and can be
  rewritten against the new client fake (`next/packages/client/src/fake.ts`).
- One commit per kept thing, naming the old file it came from.

### 4.2 What can move, what changes shape, what is rewritten

**Moves nearly as it is** (pure logic, or view code over plain data; trim,
rename, inject IO):

| Old file | Becomes | Changes |
|---|---|---|
| `sessions/composer-keys.ts` | `composer/keys.ts` | the station-free whole: send, follow-up, queue, stash, abort, effort, history, slash and mention queries, `historyStep` |
| `sessions/stash.ts` | `composer/stash.ts` | storage passed in |
| `sessions/print-line.ts` | `composer/print-line.ts` | reads the new usage shape |
| `sessions/attachments.ts`, `attaching-send.ts`, `file-drop.ts` | `composer/attachments/` | file shape from the new protocol |
| `chat/chat-draft.ts` | `conversation/draft.ts` | timers from the world clock |
| `chat/DiffAnnotation.tsx` | `transcript/diff.tsx` | none beyond imports |
| `kit/src/tool-output.ts` | `transcript/tool-output.ts` | none |
| `kit/src/usage-limit.tsx` | `composer/usage-limit.tsx` | none |
| `kit/src/chat.tsx` `TurnCaption`, `Composer` (desktop half), `ComposerFooter` | `transcript/turns.tsx`, `composer/composer.tsx` | drop the phone halves (Phone deferred) |
| `sessions/ConversationDetail.tsx` | `transcript/detail.tsx` | the new content read |
| `chat/chat-markdown-links.ts` file targets, `platform/machine-file-links.ts` | `transcript/markdown-links.ts` | a Tendy's machine and folder, not a session's |
| `sessions/downloads.tsx` | `files/downloads.tsx` | the new downloads call |

**Moves with its data shapes changed:**

| Old file | Why | Becomes |
|---|---|---|
| `chat/chat-session.ts` | the core: entries, live tail, deliveries, history, budgets; reads `ConversationSnapshot` and `ConversationDelta` | a conversation module in `next/apps/app/src/conversation` over new rows and a new delta line; keep the delivery ladder, the epoch and revision rules, the paint budget, history paging |
| `chat/outgoing-messages.ts` | anchors and witnesses depend on `SentTurn` and `Said` | over `Row` and an invocation id echoed by the daemon |
| `chat/conversation-history.ts` | pages of the old timeline | over `TranscriptPage` cursors (`transcript.ts:22-32`) |
| `sessions/Transcript.tsx` | rows over `ChatEntry`; station presentation contexts | `transcript/rows.tsx` over the richer `TranscriptRow`; contexts dropped (No page script) |
| `sessions/SessionSurface.tsx` | 1,869 lines mixing station props, presentation, boards, asks, child decks | not copied whole: its composer behaviours (send, stash, history, menus, attachments, stop, edit-and-rewind, notes) are added to `conversation.tsx` slice by slice |
| `sessions/ConversationWidgets.tsx` | presentation parts | widgets kept, the station part dropped |
| `sessions/mail-aim.ts` | session ids | Tendy ids |

**Tied to stations, rewritten or not carried:** `sessions/subagents.ts`
(the garden's "Tendies it started" region replaces it), `leaving.ts`,
`chat-session-refs.tsx` (rewritten over Tendies), `guidance-facts.ts`
(Pi-specific; keep the idea), `combined-model-picker.tsx` and
`provider-menu.tsx` (the route picker replaces them; take search and
recents from them), `pin-control.tsx` (already done), the board delta in
`speakWithBoards` (Gardens).

### 4.3 What the daemon and protocol must add

| Need | Today | Add |
|---|---|---|
| A reply's words as they grow | `assembler.ts:46` builds words from `text-delta` and keeps them | a per-Tendy line of row deltas (open, append, close) on a stream, with a revision so a gap is re-read; the data stream (`GET /v1/data/stream`, `rebuild.md:175`) sends whole values, so this is a second stream or a procedure that waits |
| Thinking and tool detail on rows | `ProgramEvent` has neither; `TranscriptRow.tool` has only a name and outcome | `thinking` events from each adapter; `tool` rows with input, output, error text, partial output, and a byte cap with "cut" |
| Files in a send | `Saying` is `{tendy, words}` (`procedures.ts:139`); `Delivery.images` always `[]` (`turns/index.ts:283`) | `tendies.say` takes files uploaded first to the Tendy's machine (`files.upload`, `files.discard`), each program handed them its own way |
| An invocation id on a send | none | `tendies.say` takes a key and answers the same for the same key; the row echoes it so the page can match its own bubble |
| How a send goes | the daemon decides (`turns/index.ts:217`) | `tendies.say` takes steer, queue or "as you see fit", and answers which it did |
| The queue | `tendies.stop` takes everything back | `tendies.withdraw` (one message) and `tendies.steer` (send one now); queued words in `tendies.state` |
| The draft | page only | `tendies.draft` read and write per Tendy |
| What you said, for ↑ | none | a read of a Tendy's person rows, newest last |
| Usage and context size | the `usage` event is dropped | each turn's usage and the model's context size (from the kept catalog) on `tendies.hosting` or the row; the reply's rate |
| Compaction on request | daemon handles the program's own compaction (`turns/index.ts:439-450`) | `tendies.compact`, a compaction row with the summary and before/after tokens when the program reports them |
| A program's commands and skills | none | the adapter's list of commands, served for the `/` menu; `/reload` where Pi offers it |
| Rewind to an earlier message | none | resume the program at a row (the old `configure fork`) |
| Earlier rows | cursors exist; files port has no ranged read (`rebuild.md:1212`) | a ranged read, and the page asking with a cursor |
| Content too large for a row | none | a content read by id and offset |
| Program widgets and status line | none | Pi's widgets and status line as events, served with the Tendy |
| Files given to the person | none | `files.give` with a downloads list on the person's machine |
| Accounts | none | the `models` second half: accounts per program and machine, sign-in, daily reset, a spent account tried again |
| Updates, notifications, terminals, diagnostics | none | each its own module (Step 6) |

### 4.4 The order, in slices

Put first what a person misses in the first hour. Sizes: S under a day,
M one to three days, L more.

| Slice | What it gives | Old files it carries | Daemon and protocol | Size |
|---|---|---|---|---|
| 1. Your words at once | Bubble on send with the clock, retry ladder, "Not delivered" with Retry and Delete on the row, invocation id | `outgoing-messages.ts` (part), `kit/src/chat.tsx` `TurnCaption` | key on `tendies.say`, echoed on the row | M |
| 2. Live replies | Words, thinking and tool calls paint as they come; paint budget; stops the 1 s re-read | `chat-session.ts:542-557, 865-964, 1438-1511`, `chat-stream.ts` | the delta stream; thinking events in the adapters | L |
| 3. What the Tendy did | Thinking rows, tool rows that open (input, output, error, progress), tool output blocks, "Message to X", aborted and error lines, the compaction divider, the switch drawn as faces | `Transcript.tsx:274-343, 431-445, 499-531`, `kit/src/tool-output.ts` | richer `TranscriptRow` | M |
| 4. Files | Attach, paste, drop, limits, chips, the attaching row, sent chips, files back on Stop; long message as a file | `attachments.ts`, `attaching-send.ts`, `file-drop.ts`, `SessionSurface.tsx:215-284, 741-791, 793-949` | files on `tendies.say`; upload and discard on the Tendy's machine | L |
| 5. The box remembers | Draft kept by the daemon, ⌘S stash, ↑ ↓ history, ⌥↑ ⌥↓ effort, ⌘↵ and Tab to queue | `chat-draft.ts`, `stash.ts`, `composer-keys.ts` | `tendies.draft`; the person rows read; a mode on `tendies.say` | M |
| 6. The print line | Context %, tokens per second, the status line, the usage limit, the busy word | `print-line.ts`, `usage-limit.tsx`, `ComposerFooter` | usage and context size reach the page | M |
| 7. Long conversations | Load earlier and newer, gaps, 200-row window from the last compaction, keep your place, "show the rest", the full-content dialog | `SessionSurface.tsx:144-160, 643-671, 1161-1168, 1619-1658`, `conversation-history.ts`, `ConversationDetail.tsx` | ranged reads; content by offset | M |
| 8. The queue | Steer now and take back one on queued rows; "Steering…" | `Transcript.tsx:557-567`, `chat-session.ts:1119-1129, 1673-1682` | `tendies.withdraw`, `tendies.steer` | S |
| 9. Commands | `/` menu with the program's commands and /compact, /reload, /model, /effort; `@` Tendies; Tendy names as links | `SessionSurface.tsx:92-97, 969-1045, 1301-1341`, `chat-session-refs.tsx` (rewritten) | the commands list; `tendies.compact` | M |
| 10. Go back to a message | The edit pencil and /fork rewind | `SessionSurface.tsx:387-431, 950-975` | resume at a row | L |
| 11. Files handed to you | Given-file card, downloads shelf, file links that open on the Tendy's machine | `downloads.tsx`, `Transcript.tsx:186-190`, `machine-file-links.ts` | `files.give`, downloads | M |
| 12. Review notes | Notes on diff lines gathered into the draft | `DiffAnnotation.tsx`, `SessionSurface.tsx:611-733` | none beyond slice 3 | S |
| 13. Program extras | Pi widgets above and below the box; the skills line; "Continue", "Revive", "Tend stopped during this turn" | `ConversationWidgets.tsx`, `guidance-facts.ts`, `SessionSurface.tsx:500-516, 1342-1351, 1657-1680` | widgets and status line; `tendies.resume` pressed | S |
| 14. Mail rows whole | Provenance, waiting and Steer now on letters, board comments with their place, aim at a letter | `Transcript.tsx:47-138`, `mail-aim.ts` | mail rows carry stamp and comment place | S |
| 15. Picker extras | Search, recent models first, catalog age, "applies to the next turn" | `combined-model-picker.tsx`, `model-menu.tsx` | recents as a setting | S |
| 16. Settings that are missing | Updates, accounts and sign-in, daily resets, ladder policies (warning, return, refusal), previews, agent sign-ins per machine, proxied servers, keyboard list, appearance in the daemon, ⌘, | `UpdateSettings.tsx`, `AccountSettings.tsx`, `AgentSettings.tsx:41-134, 336-380`, `CredentialSettings.tsx:148-182`, `ProxiedServerSettings.tsx`, `SettingsPage.tsx:161-232` | `models` second half; update and proxied-server modules | L |
| 17. Shell keys and panes | ⌘W, ⌘⇧[ ], ⌘[ ⌘], ⌘B, ⌘E, ⌫ to archive, split panes, ⌘1…9, open beside, a board in its own window | `shell/keys.ts`, `PaneTree.tsx`, `use-pane-drag.ts`, `history.ts`, `own-window*.ts` | none | M |
| 18. Notifications | Desktop notice when a Tendy asks; opening it lands on the letter | `ask-notifier.ts`, `AskNotices.tsx`, `mail-aim.ts` | none beyond the native shell | S |
| 19. Terminals | Attach to a Tendy's terminal | `TerminalAttachmentPanel.tsx`, `terminal-attachment.ts`, `ansi-background-sanitizer.ts` | a terminal module | M |
| 20. The rest of the archive and palette | Clear all, read an ended conversation, Recent across reloads | `ArchivePage.tsx`, `TendPaletteHistoryPort` | a clear call; palette history kept | S |
| 21. Health page | The daemon's health and grouped log | `diagnostics/log-groups.ts` reader | the log on the wire | M |

Slices 1, 5 (draft part), 8 and 15 need little or no daemon work and can
go beside 2. Slice 2 changes how every row reaches the page, so 3, 7 and
14 are built on it.

---

## Counts

Counted row by row from the tables above.

| | Part 1 | Part 2 | Part 3 | All |
|---|---|---|---|---|
| Behaviours listed | 108 | 27 | 42 | **177** |
| carried | 24 | 4 | 8 | **36** |
| thinner | 22 | 2 | 7 | **31** |
| missing | 55 | 11 | 18 | **84** |
| changed by a ruling | 7 | 10 | 8 | **25** |
| not settled | 0 | 0 | 1 | **1** |

Of the 25 ruled rows, 17 are the station → garden change and each names
what replaces it; every replacement named exists except a page listing
roles and templates (S8). The other 8 rest on Dropped five, No shapes, No
page script and Phone deferred.

### What reading could not settle

1. **A program's own question.** Claude Code's AskUserQuestion and Pi's
   asks reached the old composer as `pendingRequests`
   (`chat-session.ts:1274-1281`). The rebuild has Tend's asks
   (`messages.ask`, the needs-you region) and refuses or gates program
   calls. Whether a program's own question reaches the person in the
   rebuild was not found in the code read.
   **Answered 18 November:** it becomes a Tend ask, on the board's
   needs-you list and in the conversation.
2. **Board comments as mail.** Whether a comment delivered by
   `comments.send` reaches a transcript as plain mail words or with its
   board and place; row 76 assumes plain words.
3. **Leaving** (E28): whether the rebuild hides an ended Tendy and its
   children at once before the daemon answers.
4. **The file editor and freehand pen** (E9, E24): the rulings name "the
   file explorer" and "diagrams made of shapes"; whether the person meant
   the desk's editor and the pen too is his to say.
   **Answered 18 November:** the editor went with the explorer; the pen
   stays, since comments draw marks with it.
5. **Context size and Pi's compaction tokens**: whether each program
   reports its model's context size and Pi a before/after token count
   (`composer-proposal.md`, "What only a real program can show").
6. **Whether "steer or queue is the daemon's choice" is ruled.** No words
   of the person's were found; row 6 reads it as thinner.

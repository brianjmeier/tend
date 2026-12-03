# 02 · Security findings to revisit

Status: wontfix
Status was: wontfix (for now)
Created: 2026-11-02

## Why
Brian's ruling (2026-10-31, again 2026-11-02): security in Tend is a trade-off. No sandboxing
for now, and no fix loop. During the Rust build the automated scanner flagged these, and each
was skipped as low-impact or as parser hardening. They are kept here so they can be revisited,
for instance before the Rust build replaces the TS version or links machines that are not
Brian's own.

## What was skipped (newest first)

| # | Where | Finding | Why skipped |
|---|---|---|---|
| 20 | `tools/pr/src/rules.rs` (R-484) | Each `pr.merge_rules` change posts one PR comment under the person's GitHub token, so a session that sets and clears its own rules over and over makes Tend comment each time; the comment carries only Tend's words (a note reads "a note the person must clear", mentions and links are made inert) | No rate limit in TS either; an agent already posts through `pr.progress`, and Safety judges each call |
| 19 | `tools/safety-rules` starter | The narrowed dotenv denies refuse `.env` and `.env.*` as a word or after `/`, `:` or `=`, so a short flag's attached value still reaches a dotenv file (`rg -g.env x`, `rg --hidden -g.env.local x`), a redirect does too (`cat <.env`), and a file named like `prod.env` is no longer refused by a shell read (`cat prod.env`). Putting `*.env` and `*.env *` back would catch `prod.env` and still pass `grep process.env.NODE_ENV src` and `cat config.env.ts`, but it refuses `rg process.env src` and `rg -l process.env`, the same mention-not-a-file lines the ruling frees, so it was left out. Pattern matching cannot follow every spelling; the sturdy fix is to split each command into words and judge each word's basename after removing a flag prefix (`-X`, `--opt=`, `rev:`) | Brian's ruling 2026-11-03: deny real dotenv paths only, so `grep process.env.NODE_ENV src` and `cat config.env.ts` pass; and no security-fix loop. A `*.env` name that is not a dotenv path is outside the ruling |
| 18 | `adapters/codex`, `tools/safety-rules` | A Codex agent on on-request reads any file in its sandbox with no rule asked. A plain command can still reach a secret the deny list does not name that way: a symlink to `.env`, `cat ../up/token`, a bare relative `gcloud` folder (`ls gcloud`) | Brian's ruling: no sandboxing for now; patterns cannot be whole. `* gcloud` is left out as it would refuse `which gcloud` and `grep gcloud src` outright |
| 17 | `tools/github/src/facts.rs`, `tools/pr/src/locks.rs` | A named gate lifts on a check whose latest run is skipped or neutral, matched by check name only, so a PR's own workflow could name itself after the gate's check | Ported TS named gates; Brian's repos only |
| 16 | `scarves/upkeep` | A filed report's title goes unquoted into the keeper's brief, and the keeper reads every machine's transcripts, so an agent-filed report can steer it | Brian's ruling: the keeper reaches all of Tend; Safety judges what it does |
| 1 | `scarves/home` | Home picks `pr.close`, `pr.dismiss`, `pr.rule_met` and other PR presses, guarded by Safety's semantic gate rather than a person's confirmation | Follows TS Home; Safety judges each call |
| 2 | `tools/pr/src/rules.rs` | A merge-rule proof link is checked by prefix, not parsed; auto-merge turns back on between head judgments | Faithful TS port; the next keep judges the new head |
| 3 | `crates/tend-asks` (D27 close) | Any session may close another's ask: no relationship limit, no length cap on the reason, no person confirmation | Brian's ruling to follow TS (the closer's hand is kept) |
| 4 | `tools/safety-rules`, adapters | Paths are matched lexically: symlinks are not resolved, case-insensitive volumes are not folded, `/tmp` and `/private/tmp` don't match | Parser hardening |
| 5 | claude-code adapter | Grep/Glob are judged by `path` (default `.`), not by an absolute `pattern`/`glob` | Parser hardening |
| 6 | codex adapter | An `apply_patch` touching several files, or moving one, is judged as one whole call | Usually goes to review anyway |
| 7 | `crates/tend-daemon/src/sessions.rs` | An agent-initiated start may wear any compiled scarf, the safety reviewer included | A started reviewer holds no check to judge |
| 8 | `scarves/safety-reviewer` | The reviewer holds `messages.mail`/`ask`/`withdraw`, a prompt-injection pivot | Every agent scarf has them, as in TS; words only |
| 9 | `crates/tend-daemon/src/far.rs` | The far end runs abort, delete, rest, revive and file reads without checking the forwarded hand | Only Home reaches it, from the person's own routes |
| 10 | `crates/tend-daemon/src/lookup.rs` | A linked machine's roster can claim ids or callsigns that collide with local ones; far callsigns are not validated before mail signatures | Paired machines are Brian's own |
| 11 | `crates/tend-mail` | The far outbox gives its letters to whichever machine collected most recently | Paired machines are Brian's own |
| 12 | `crates/tend-link/src/link.rs` | A `Cancel` from one lane can abort a call another lane started | Paired machines are Brian's own |
| 13 | `crates/tend-daemon/src/lib.rs` | `Verb::HandOff` reaches any garden's role from any session | Hand-offs by role are the design |
| 14 | S17 card | Two unbuilt lines were dropped (7ce7250dc): the review-request rule failing closed, and session text reaching the reviewer only as data | Parser hardening |
| 15 | whole system | No OS sandbox; Safety (semantic) is the boundary | Brian: not now; sandboxing and Safety clash |
| 16 | `crates/tend-gardens` | "Create it" names the suggestion by garden id, so a dismiss and a fresh suggestion between the person reading and pressing makes the newer one | One waiting suggestion per id already stops the plain swap; a hash token is more than the hole is worth |
| 17 | `crates/tend-gardens` | The person's presses on a suggestion or an end met are not bound to a hash or version of what they read | Pending claims are already refused a swap, and the person sees the scarves before "Create it" |
| 19 | `crates/tend-daemon/src/lookup.rs` | A linked machine listing a callsign used here makes that callsign ambiguous, so a verb or mail naming it is refused until a caller uses the id (an id here always wins); a row may also claim another far machine's id | Refusing beats misrouting; paired machines are Brian's own. Machine-qualified refs would end it; not tonight |

## Taken instead (for reference)
Caller hands forwarded instead of `Hand::Person` (Tendy starts, far reads); `~` and unreadable
paths go to Check; a hook `cwd` outside the launch folder goes to Check; deny rules decide before
the off-hours override; program Slack sends meet the hours rule; the close notice keeps the
closer's voice; presses bound to the board they were drawn on.

## How to revisit
Pick a row, write a test that shows the hole, and weigh the fix against Brian's trade-off rule.

## The phone seal's secret sits in the state document (2026-11-02)
The home's static key is kept in `phones/gateway`, in the private state folder, as TS keeps it in `gateway.json`. Any process of the person, an agent's program among them, can read it and pose as this home to a phone that pinned it. Skipped: it needs the keychain or a key no session's user can read. A phone's credential is kept only as its hash.

## The phone line's send queue has no cap while the door stalls (2026-11-03)
f889dd901 made `tend-line`'s outgoing queue unbounded so a stop keeps its place. Checked: the writer waits on `send.send(frame)` with no time limit and the heartbeat runs in that same loop, so a door that stops reading never ends the line, and frames from later requests pile up. The caller is the phone's own app, so the growth is slow and needs a stalled relay. Taken in step 6: the writer gives up on a send after the heartbeat's missed-ping window and ends the line, which drops the queue.

## A linked machine's hand-off isn't checked again at home (2026-11-03)
Hand-offs across machines reach home's `Verb::HandOff` with the sender's scarf and garden as the far machine reports them, and nothing at home limits which garden or role it may name. Skipped: a linked machine is the person's own and is trusted the same way as its other calls, and hand-offs crossing through Home are ruled. An allow list needs a ruling on what may cross.

## The far side trusts what Home sends over the link (2026-11-03)
`tend-daemon/src/far.rs` runs `gardens.create`, `gardens.end`, `settings.write` and the rest for any hand that arrives on the link, without checking it is the person's. Its hand-off builds the caller with a fixed `home` scarf rather than the real sender's. The link's credential comes from the Mac, and Home makes its checks before forwarding, so this only matters if a linked machine is compromised. Skipped: session verbs already take no hand (the `shortcut:` at `far.rs:67`), and the fix belongs with D11's verbs. Same family as the hand-off row above: it needs a ruling on what may cross.

## Attachment names keep some invisible characters (2026-11-03)
`plain_file_name` strips the common format characters but not all of them: tag characters (U+E0000 up) and U+FFF9 to U+FFFB pass into the `[Attached file ...]` line of a prompt. Skipped: the name comes from a file someone chose to attach, and the common cases are closed. Fix when revisited: an allow list by Unicode category.
## A refusal route is not checked when written (2026-11-03)
`models.ladders`: a ladder's `onRefusal` is held to the scarf's fence and accounts when a refusal walks it (`Walk::new`, `decide`), not checked for an account this machine lacks when the setting is written. A bad route is passed over silently. Skipped: no harm reaches past the fence; say it at the write when Settings draws ladders.

## A plan row's PR can name any repository Tend works on (2026-11-03)
`plan.rows` takes a row's PR from an agent, and its Auto merge press runs on that repository once the person presses it. The press names `owner/name#number` in full, and `pr.auto_merge` refuses a repository outside `github.repositories`, so it can't reach further than the person's own settings. It isn't held to the PRs placed in the row's own garden. Skipped: that needs the plan to read `pr.placed`, which a board read with no Tendy doesn't do today.

## Codex on `on-request` (2026-11-03)
Brian chose `approval_policy="on-request"` because 0.162.1 refuses `untrusted` and Codex isn't a priority for now. So the model decides when to ask, and sandboxed commands run unjudged. Skipped until Codex matters: declining an ask that leaves the sandbox (its `reason` field reads like part of the command), keeping `TEND_SESSION_TOKEN` out of sandboxed commands through `shell_environment_policy`, and journaling what `item/started` reports. Untested against a real escalation, since tests use only the Claude subscription.

## The phone door on the network has no cap on idle pipes (2026-11-03)
`tend-phone/src/listen.rs` opens a port on the network while phone access is on. Each pipe must say hello within `HANDSHAKE`, every byte after that is sealed to the pinned fingerprint, and a code is one-use with five tries. But a sealed pipe with no session stays open, and nothing caps how many: TS closes one after 30 s and keeps 8 per route (`docs/mobile-connections.md`). Anyone on the network can hold sockets, and five wrong codes burn the one showing. Skipped: it costs memory and a re-press, not access; do it with the relay link, which needs the same count.

## A paired phone's credential is a file, not in the Keychain (2026-11-03)
`mobile/kept.rs` writes the device credential to `paired.json` in the app's own folder, owner-only. TS holds a non-extractable P-256 key, and D050's pairing signs with it, so a stolen credential there is worth nothing; here it is a bearer, and it rides the sealed line only. A backup that includes the app's documents carries it. Skipped: it needs a native seam to the Keychain and Keystore. Revoking the phone ends it, once Settings offers that.

## Yolo through the state files (step 9e, 2026-11-03)
`gate.safety` is written only through the person's credential: `settings.write` and `stations.configure` refuse an agent's. An agent on this machine could still edit the state document on disk (`<data>/state/parts/`); the starter denies edits of `safety/rules.json` but not of that folder, so such an edit goes to the reviewer as any other call left to judgment. Skipped: no sandbox for now, as ruled. A `denyAbsolute` line for `*/state/parts/*` in the starter's `tend.edit` and `bash` would close it for the rules' reach.

## A plan batch trusts how its holder came to hold it, and rows say what they are (2026-11-04)
`tools/plan/src/ledger.rs` `batch_holder`: a small ticket joins any session that holds fewer than the batch's limit at that step, even one that took its cell through `plan.claim` or one wearing a different scarf than the column names. `plan.rows` also takes `batch` and `person_only` from any caller that picks it. So an agent that tells a row first can put a ticket into a batch, or leave `person_only` unset. A merge keeps a mark but never clears one. Skipped, per the no-loop rule. Sturdy fix: record the batch on the board when `plan.start` starts its holder in the column's own scarf, join only through that record, and let only the plan's rules (Tend or the plan's code Tendy) set `batch` and `person_only`.

## A follow-up's generation is whatever its filer says it follows (2026-11-04)
`tools/tickets/src/lib.rs` `Filed::of`: the generation that holds a follow-up of a follow-up for the person's spec (R-408) comes from the `follows` value the filer passes to `tickets.file`. An agent that leaves it out files a first-generation ticket and gets past the gate. Skipped, per the no-loop rule. Sturdy fix: derive `follows` from the filer's own session (the ticket its garden placed it on), never from the input, and refuse a follow-up filed from a session that wears no ticket.

## A checkout read parses the worktree's own index (2026-11-04)
`adapters/git` `checkout` (`Cx::checkout`, which the plan's rest rule uses since the plain-git read was removed) runs through the one runner. The admitted config means no filter, driver or fsmonitor runs. But it hands git `GIT_INDEX_FILE` at the worktree's index in `<clone>/worktrees/<name>/index`, and it reads the worktree's `.gitignore`. An agent can write both, so git parses a file the agent made; nothing it holds can name a program. Skipped: the read can only answer wrong counts to the holder's own rest rule. Sturdy fix if that matters: check that the index is a plain file inside the git directory Tend recorded, as `check` does for `.git`.

## A proxied sign-in's code passes through Home's Tendy (R-470, 2026-11-04)
With no Settings › Agents row yet, the person signs in to a proxied MCP server by telling Home's Tendy, which calls `proxied.signIn` and `proxied.signedIn`: the landing address, with its one-use authorization code, rides the Tendy's transcript. The code is worth nothing without the PKCE verifier and flow key the daemon holds, and the flow ends on its first use, so no token reaches a session. Skipped until the row exists: then the press goes to the person's credential alone and the Tendy no longer picks the two sign-in tools.

## An agent that begins a proxied sign-in can finish it with a code it chose (R-470, 2026-11-04)
`proxied.signIn` answers the authorization url, `state` and all, to the session that called it, so that session can call `proxied.signedIn` with an address carrying the right `state` and a code from a sign-in of its own, tying the server to an account it controls. A landing must carry the sign-in's `state`, and only the person may paste a bare code, but neither stops the caller that already holds the `state`. Skipped with the Tendy entry above, which the same row ends. Sturdy fix: only the person completes a sign-in (`proxied.signedIn` refuses every hand but the person's), and the url goes only to a surface the person sees, never into an agent's answer.

## ~~Proxied sign-ins share one keychain service across installs on a Mac (R-470, 2026-11-04)~~ Fixed 2026-11-08
Fixed: each install keeps its sign-ins under its own service, `Install::own_name("proxied-mcp")` (bundle, then a hash of the data folder), so the TS app, a release, a checkout build and a `--under` test daemon never share one. Sign-ins kept under the old shared service are not carried over: sign in to each proxied server again once.
`tools/proxied` keeps each sign-in under the service `dev.michiadas.tend.proxied-mcp`, keyed by server name, so two daemons on one Mac (the installed app and a `--under` test install) read and write the same item for a server both list. No test signs in to a real server, so none writes there today. Skipped: it leaks nothing to another user. Sturdy fix: key by the install as well as the server, as TS keyed by machine.

## Proxied OAuth endpoints are judged by their written host, not where it resolves (R-470, 2026-11-04)
`tools/proxied` refuses a discovered endpoint on a private or link-local IP literal and requires https elsewhere, but a public-looking hostname whose DNS answers a private address (or rebinds to one) passes, since the check reads the url and `World::http` resolves later. Skipped: it needs the resolved address at send time. Sturdy fix: an `Http` that refuses private and link-local peers for the sign-in's requests, as the connect happens.

## Proxied OAuth and MCP requests follow redirects past `trusted()` (R-470, 2026-11-04)
`tools/proxied` checks each discovered url (`trusted`, read by `reqwest::Url`, the parser the real `Http` uses), but `World::http`'s real client follows up to ten redirects and resolves names itself, so a server can answer a token or MCP request with a redirect to a private host, or a name can resolve to one; CGNAT 100.64/10 is not counted as private either. Skipped, as the last round of findings for the proxy. Sturdy fix: a client for the proxy's OAuth and MCP requests with redirects off, and a resolver that refuses non-global addresses and pins the address it checked, so the check holds where the connection is made. The url check's address classes also miss 0/8, 100.64/10, 198.18/15, 192.0.0/24, 240/4, an IPv4 embedded as `::a.b.c.d`, 64:ff9b::/96, 2002::/16 and fec0::/10; that resolver's non-global test should count them all.

## An Ogidoc server is known by its port and its name (R-480, 2026-11-04)
`tools/ogidoc` keeps each Builder's Ogidoc server as `127.0.0.1:<port>` and refuses a state, and every move, from a server answering for another session's name, so a port taken again by another session's Ogidoc is never followed or moved. Two sessions both named `greet` (two checkouts, same plan name) on one port reuse would still pass. Fixed cheaply: the name check, the plain-env allowlist, the bridge as words in the command instead of a file the Builder could rewrite, a turns folder that is a link refused, and names held to plain names. Skipped: a per-start token. Sturdy fix: Ogidoc echoing a token `ogidoc.start` mints (it has no such flag today), checked on every read.

## Ogidoc's git still reads the checkout's own config (R-480, 2026-11-04)
`tools/ogidoc` starts Ogidoc, which commits in the Builder's checkout, with `GIT_CONFIG_NOSYSTEM=1`, `GIT_CONFIG_GLOBAL=/dev/null`, and `GIT_CONFIG_COUNT` forcing `core.hooksPath=/dev/null`, `core.fsmonitor=false` and `commit.gpgSign=false`, under an empty HOME of its own (`$TMPDIR/tend-ogidoc/<session>`). A test sets a hook in the checkout and shows it never runs. The repo-local `.git/config` still steers git, and the agent can write it: an alias, a diff or merge driver, a filter, or `core.sshCommand` could name a program the forced keys do not cover. Global config being off also means Ogidoc commits as a fixed `Ogidoc <ogidoc@tend.invalid>`, not as the person. Skipped, per the no-loop rule. Sturdy fix: Ogidoc's commits go through Tend's git port, as the `adapters/git` admitted config does for Tend's own git.

## Ogidoc's empty HOME lives in the shared temp folder (R-480, 2026-11-04)
`tools/ogidoc` `home_of` gives each Ogidoc `$TMPDIR/tend-ogidoc/<session>` (or `/tmp/...`) as HOME, and keeps the bridge's turn files in it (moved there out of the checkout, R-480 follow-up), and creates it with `create_dir_all`, which takes a folder that is already there; only a home or turns folder that is a link is refused. Another local user could make it first, or make it a link, and plant a `.gitconfig` or `.ogidoc` registry Ogidoc then reads (global git config is off, but Ogidoc's own registry and other tools that read HOME are not). On macOS `$TMPDIR` is per user, which narrows this to the same user. Skipped: neither the SDK nor `Files` offers a folder the daemon owns, an owner check or a mode, so the fix needs new port surface. Sturdy fix: a daemon-owned scratch folder on `Cx` (under its state or data dir, created 0700), and refusing a HOME that is a link or owned by anyone else.
The same goes for the bridge's turn files, which now live in that home: on macOS `$TMPDIR` is a private per-user folder, and only the `/tmp` fallback is shared.

## A turn file is checked, then read, as two steps (R-480, 2026-11-04)
`tools/ogidoc/src/turns.rs` `latest` asks `files.kind` that `turn-N.prompt` is a plain file, then reads it by path. The turns folder now lives in the session's Ogidoc home, outside the checkout, so a Builder held to its checkout cannot reach it; one that can write `$TMPDIR` could still swap the file for a link between the two, and the read would follow it into any file the daemon can read; its words then reach the Builder as a prompt. Skipped: the window is small, and the Builder gains only what it could read through its own tools. Sturdy fix: a `read_nofollow` on `Files` that opens once with `O_NOFOLLOW` and fstats the descriptor to check that it is a regular file before reading.


## A secret ask's answer reaches an asking session through its transcript (R-250, 2026-11-05)
D27 now keeps no value of a secret ask (`AskField::Secret`, judged from the ask itself, not from a flag the answerer sends): the state document and the answer said back carry `(a secret, kept nowhere)`, and the value waits in memory until Undo is over, tested by reading every file under the state folder. But a session asker hears an answer as words delivered into its conversation, so the secret lands in that session's transcript rows on disk and in its program's context. A code Tendy asker gets it in memory only. No Rust tool raises a secret ask yet, so nothing reaches a transcript today. Sturdy fix: a secret ask's answer goes only to the asker's code (the tool call waiting on it), never as words into a conversation.


## Nothing caps how deep helpers go (step 10 garden tree, 2026-11-05)
A Builder, Reviewer, Scout or Spec writer may start helpers in its own scarf (`Scarf.helpers` lists itself), and each helper may start its own. Nothing counts depth or how many a session has started, so one turn that loops on `helpers.start` can fill the machine with agents, each a real program and model spend. Ending the top session ends them all (`Sessions::end` ends a planter's helpers at any depth), and the person sees them on its board. Skipped: no cap was ruled, and the spend is the person's own subscription. Sturdy fix: a depth and count limit on a session's helpers, as a Home-only setting, refused at `holds` with the limit named.

## A hand-off at Home to a role bound to the `home` scarf would start a Home Tendy (9i (e), 2026-11-05)
`Verb::Start` refuses the `home` scarf to every hand but the person and Tend, since a session wearing it in Home reads every garden (`Roster::reads`); that fix is tested (`no_agent_or_code_tendy_starts_a_session_wearing_homes_scarf_and_the_person_may`). A hand-off that `Gardens::resolve` answers by starting a holder does not go through `Verb::Start`: were a role at Home bound to the `home` scarf, an agent's hand-off there would start one. Nothing binds such a role today (New garden refuses `home`, and Home's roles are the person's). Sturdy fix: `resolve` refuses to start a holder wearing `home`.

## A saved decision may hold look-alike letters (9i (i), 2026-11-05)
A decision's text is plain by an allowlist from std (`tool_verdicts` `plain`: letters and digits of any script but the Hangul fillers, ASCII's printable characters, spaces, line breaks and nine typographic marks), refused at `safety.propose` and filtered again wherever decisions are read, so nothing invisible, tagged, varied or turned around reaches the person or the reviewer, and the board draws the text verbatim as a note, never as markdown. Letters of other scripts stay, so an agent could write `аll` with a Cyrillic `а`: the person and the reviewer read the same characters, so the words saved are the words enforced, but a look-alike could read as a different word to the person. Skipped: std has no confusables table, and the text grants only what the reviewer reads it to say. Sturdy fix: a confusables check (Unicode TR39 skeletons), or holding decisions to the scripts the person's own typed lines use.

## A monitor's repeats were waved through whatever they did (9i (f), 2026-11-05; fixed)
As first landed, the Safety gate allowed in code every check marked `MadeBy::Monitor`, so an agent could add a monitor on a write or a destructive tool and have it run unreviewed on every beat, and a first check the gate was still deciding (`Queued`) still added the monitor. Fixed test-first: a monitor is added only once its first check is allowed (refused or still deciding refuses the add), it keeps the call that check passed as a hash (`CallHash`), and D3 marks a repeat as the monitor's only for a tool that only reads whose call matches that hash; anything else is judged on every beat as its owner's, the rules' deny applying to all of them. Left open:
- Ogidoc's follower monitor checks `ogidoc.sync`, which draws and asks, so it is not a read: under the starter rules each beat is judged like any call, which may start a review on every beat. Either the starter rules allow `ogidoc.sync` or the follower needs no gate on its own tool's beat; Brian to say.
- A monitor kept before the hash was named has none, so its repeats are all judged as its owner's (safe, but a reviewer may hear each beat).
- `only_reads` is the tool's own word; a tool that marks itself a read but changes something would ride its monitor's repeats unreviewed. Each tool's test is where that is held.


## The first-line Fixer's push gate is a parser, not a wall (2026-11-08)
`scarves/safety-gate/src/commits_only.rs` lives on the unlanded branch `wip-first-line` and waits for Brian's colour ruling. It refuses pushes and GitHub writes by reading each command. Two review rounds were taken:
- it fails closed on lines it can't read;
- git subcommands are an allowlist;
- `fetch`, `-c` and assignments before a command are refused;
- `rebase -i`/`--exec` are refused;
- inline-only GraphQL;
- no HTTP clients aimed at GitHub.

**Logged, not fixed:**
- `export` or `declare` setting `GIT_*` or `EDITOR` in an earlier link of the same line;
- an assignment before `gh`;
- `rebase -s`/`--strategy` naming an external program;
- `commit` with no `-m`, `-F` or `--no-edit`, which opens an editor;
- a hook that pushes;
- a script file the session writes and then runs;
- a garden on Yolo.

**The real fix:** run first-line sessions with no push credential and no push URL, so a push fails whatever the command looks like. Brian's call.
- Knitting (T20, S22; step 10, 2026-11-08), after the security review's one round: an agent's proposal may combine only tools some compiled agent scarf picks, shows the person every tool and each skill whole before the agent's one-line why, and the code ask card shows that context whole. Not held, by design: a scarf the person writes or edits in their library by hand is read back holding any tool the build has, since the person owns that source (AGENTS.md: droppable source the user owns; nothing refuses the owner's own edits). Also not done: a proposal's skill is plain text but may still say anything to the agents that wear it, which is the person's to read before Lock it in; Home's scarf picks `overseer.press` and other powers, so they count as agent-pickable.

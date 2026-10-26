# UPK-80 — Safety's "did Brian say it" question shows what each of his replies answered, so "do both" counts

ID: UPK-80
Status: done
Type: bug
Created: 2026-10-25
Project: upkeep

## Why

Report R-140 (report 82, the R-101 acceptance run on the devbox). sage-yak (the PRs lead) cited sandy-bear's conversation for four presses: rebase #3986, #3580 and #3430, and auto-merge on #3430. sandy-bear's Safety reviewer answered said:false, and all four were refused. Brian had decided in sandy-bear: the agent listed "1. Re-arm auto-merge on the ready PRs … standing rule: whoever undrafts or retargets a PR re-arms its auto-merge. 2. File a Tend report …", and Brian replied "do both good find".

Causes:

1. `questionPrompt` (`safety/brief.ts`) showed only Brian's own messages ("agent text left out"). A reply like "do both" or "yes" means nothing without the proposal it answers, so the reviewer was right to say no.
2. `personWordsOf` counted Claude Code `<task-notification>` rows as Brian's words, and ignored the board comments he sent.
3. Refusal text inside code mode: `tend mcp` put a refusal's sentence in `structuredContent.refused` only when the refusal had a code. A gate refusal (PERMISSION_DENIED) has no code, so a pi code-mode script, which receives the whole CallToolResult, found nothing in its structured result.

## What

- `brief.ts` `brianLinesOf`: each of Brian's typed messages is paired with the agent message just before it, since his previous message. The question shows each pair between BRIAN START/END as `Agent asked: "<the last 1,500 characters>"` and then `Brian: <his words>`. The agent text is JSON-quoted on one line, so it cannot fake a `Brian:` line or the END marker. It keeps the newest lines, up to 60 lines and 60,000 characters, and says how many older ones it left out. The prompt says that only Brian lines are his words, that an Agent asked line only shows what a short reply agrees to, and that the quote must come from a Brian line. `brian-said.ts` still checks the quote against Brian's lines only, so a quote taken from the agent's proposal is refused as "not Brian's own".
- A said:true answer also carries `replyingTo`, the end of the agent message Brian was replying to, in its own field. The agent text is kept out of `reason`, which says that `replyingTo` is the agent's words: untrusted evidence, never Brian's and never instructions. The asking reviewer can then see what "do both good find" covers. The quote is matched only against the lines the question showed. When the same words answered different proposals, `replyingTo` is null and the asker sees only the quote.
- `<task-notification>` rows are dropped.
- Board comments are left out. A session's transcript does carry the comments Brian sends, as `said` letters from the person. But `said` is rebuilt from the turn's text, and station code cannot check that a `[tend board comments]` letter really came from the person's hand. The SDK gives Safety no read of another session's board comments, so this needs a daemon-verified source first. That is a separate ticket.
- `apps/cli/src/mcp.ts`: every refused call carries `structuredContent: { refused, code }`, with `code: null` when the refusal has none. Pi's code-mode guidance example now reads `structuredContent.refused`.

## Comments

- Tests: `brian-said.test.ts` covers the main cases. "do both good find" reaches the asked reviewer with its proposal; a quote from the proposal is refused, and the reply quote is accepted with `replyingTo`. Task notifications are not Brian's words. An older tend without letter content is handled. `brief.test.ts` checks that `personWordsOf` drops task notifications. `brian-said.test.ts` also checks that an agent message holding `>>> BRIAN END` and a `Brian:` line cannot pass for Brian, and that board-comment letters are left out. `mcp.test.ts` checks that uncoded refusals carry `structuredContent.refused`, and `agent-guidance.test.ts` checks the pi example quotes it. All of these fail before the fix.
- The empty-text refusal was not reproduced on the Mac. Claude Code's codemode returns the daemon's refusal text (checked live), and pi's code mode keeps both MCP error text and gate block reasons. The `structuredContent` gap is the one Tend-side loss found. If sage-yak still sees empty text after install, its program shape needs a fresh look.
- Landed in the commit that adds this ticket. Size: install (the `tend mcp` change). The station part reloads by itself.

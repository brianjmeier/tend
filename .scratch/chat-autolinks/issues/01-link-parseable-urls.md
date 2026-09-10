# Automatically link parseable URLs in chat

Status: ready-for-agent
Type: task
Created: 2026-09-10

## Request

Brian: “We need to parse those kind of URLs as well. Everything that can be a
parsable URL should be a URL.” This is a new feature, following investigation
of apparently unclickable links in the installed Tend chat. Brian requested
this ticket and a handoff to Claude rather than implementation by Codex.

## Evidence and diagnosis

- Installed `/Applications/Tend.app` reports `0.0.1-alpha.16`.
- The open chat's assistant message says “THE-5077 is live” followed by a bare
  `https://linear.app/get-theo-ai/issue/THE-5077/gc-intake-one-image-heavy-binder-pdf-trips-the-per-run-visual-evidence`.
  Native accessibility exposes that URL as text, not a link.
- Rendering the same bare URL with the current Markdown component produces
  zero anchors. Rendering `[THE-5077](https://linear.app/get-theo-ai/issue/THE-5077)`
  produces one anchor. All 17 existing Markdown tests passed.
- This limitation predates alpha.16: `2cb44a66` (2026-08-19, chat prototype)
  recognized only explicit Markdown link syntax; `1fa4aa9d` (2026-08-20)
  carried that behavior into production chat. No recent regression was found
  for this concrete example.

## Implementation outcome

Recognizable, parseable URLs in chat prose become real, accessible, clickable
links without requiring `[label](destination)` authoring. Apply generic URL
handling, not site-specific rules for Linear, GitHub, or other services.

Read `AGENTS.md` and `docs/rebuild-plan.md` before planning or implementing.
Primary implementation ownership is `packages/renderer/src/chat/`; inspect
the transcript callers to cover the intended chat surface. Coordinate any
necessary expansion into platform/native opening code explicitly in the
implementation report. Do not install dependencies or modify the installed app
or `~/.config/tend/`.

Use the existing link classification and platform opening paths for both
explicit and automatic links. Reuse the URL parser to validate candidates;
regex recognition alone should not manufacture destinations from malformed
text. Preserve original displayed text and meaningful URL components.

## Acceptance criteria

1. The reported bare Linear URL opens through the desktop shell, as an
   explicit Markdown web link already does. Browser/mobile rendering retains
   the appropriate existing platform behavior.
2. Cover HTTP/HTTPS, mixed-case schemes, query strings, fragments, percent
   encoding, ports, localhost, IPv4/IPv6 and internationalized domains.
   Recognize angle-delimited URLs and common scheme-less web addresses
   (`www.example.com`, `example.com/path`); document the default scheme.
3. Audit other URL forms against existing supported opening capabilities,
   including file URLs and mailto. Brian's request is broad: do not silently
   claim that all URL forms work if only HTTP is implemented. Clearly state
   supported schemes and any capability gaps. Maintain protection against
   executable/unsafe destinations such as `javascript:` and `data:`.
4. Sentence punctuation and enclosing parentheses/brackets do not corrupt
   destinations; balanced parentheses within a URL, query delimiters and
   fragments remain intact. Angle-delimited or explicit destinations can
   disambiguate meaningful trailing punctuation.
5. Existing explicit Markdown links remain correct and never acquire nested
   anchors. URLs inside bold/italic text, headings, lists, blockquotes and
   table cells behave consistently. Inline code and fenced code remain
   literal; URL characters must not accidentally become emphasis markup.
6. Streaming partial text remains stable: incomplete or invalid URLs stay
   readable, and complete destinations become/update links as output arrives.
7. Add behavior-first tests covering the reported example, real click routing,
   punctuation/formatting, malformed/unsafe input, existing explicit links,
   file routing where applicable, and browser fallback. Avoid pathological
   scanner behavior on long streamed text. Check transcript coverage for user
   as well as assistant prose; document any deliberate limitation.

## Relevant code

- `packages/renderer/src/chat/chat-markdown-inline.tsx`: inline recognition
  (`INLINE_PATTERN`, currently only explicit links) and anchor click handling.
- `packages/renderer/src/chat/chat-markdown-links.ts`: URL/file classification
  and destination safety policy.
- `packages/renderer/src/chat/chat-markdown.tsx`: block rendering and inherited
  file machine/notice context.
- `packages/renderer/src/chat/chat-markdown.test.tsx`: existing 17 tests.
- `packages/renderer/src/sessions/Transcript.tsx`: transcript rendering callers.
- `packages/renderer/src/platform/external-links.ts`: installed native opener.
- `packages/renderer/src/platform/machine-file-links.ts`: file routing.
- `apps/desktop/src/adapters/capabilities.ts` and
  `native/tend-shell/src/desktop/mod.rs`: native external opener currently
  accepts HTTP/HTTPS only; do not equate URL parseability with native support.

## Verification and handoff

Codex investigated and reproduced the missing automatic linking. An initial
test draft was removed when Brian requested ticket-only handoff; no feature
implementation is supplied. The shared checkout has unrelated ongoing edits,
particularly in shell/search and kit code: do not sweep them into this work.

Run relevant chat/transcript tests and UI type checks, plus any gates required
by changed boundaries. Report changed paths, decisions, remaining capability
questions, verification and installation status. Do not push, publish or
install without Brian's authorization.

## Comments

2026-09-10 — Handed to Claude using computer use in the Claude desktop app.
The Tend repository was selected; the brief was included in the submitted
message because this local ticket is not pushed. Verified the new session
“Tend chat URL autolinking” shows Running and Claude is responding.
Session: https://claude.ai/epitaxy/session_01Ay8ak3diWo9qwo8A4Cyi5y

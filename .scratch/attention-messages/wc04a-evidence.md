# WC-04a — Messages copy and contract

This is a partial WC-04 slice, stacked on HR-04 PR #173 at
`0830cbb9aae91a3c96346c8417e1eb48a20ade97`.

## Scope and decisions

The twelve reserved product/docs paths are the kit chat primitive, renderer
Transcript and its test, Tend catalogue/types and its test, action-schema hint,
daemon mail-delivery and its test, example worker monitor guidance, and the
architecture, rebuild-plan, and chat-surface-plan documents.

Delivered coordination now has the visible label **Messages**. Catalogue,
delivery, and example guidance use coordination-message terminology and describe
ordinary human conversation through the chat composer and `sessions.prompt`.
Documentation removes promises of a current SessionMail export, mailbox drawer,
or mailbox composer. Generic authored `inbox(draw)` attention is retained.

Public names, schemas, optional `to: user`, `[tend mail]`, stamped authors and
revisions, message bodies, authorization, ordering, delivery, and wakes are
unchanged. No live configuration was accessed or changed.

## Verification

- Behavior-first UI red: the Messages assertion failed against the old label.
- Catalogue/delivery red: 2 expected failures, 38 passes before copy changes.
- Combined Transcript, catalogue, action-schema, mail-delivery, and session-mail
  tests: 124 pass, 0 fail, 607 assertions across five files.
- `bun run check-types`: core, UI, and examples passed.
- `bun run check-deps`: boundaries and daemon runtime ownership passed.
- `bun run build` and `bun run build:mobile`: passed; existing advisory warnings
  about chunks larger than 500 kB remain.
- `git diff --check`: passed.
- Browser inspection of the actual renderer Entry component in a local preview:
  Messages label and session/context sender text visible at 1280x720 and 390x844;
  text wraps at phone width. This is component preview evidence, not native-device
  or real-daemon delivery acceptance. Local preview files are not part of this PR.

## Remaining work and dependencies

WC-04 is not closed. Diff annotations still send through mail; collecting notes
into the existing chat draft requires the separately coordinated WC-04b slice.
Independent review and human acceptance remain outstanding.

No dependencies added, removed, or upgraded. No manifest or lockfile changes.

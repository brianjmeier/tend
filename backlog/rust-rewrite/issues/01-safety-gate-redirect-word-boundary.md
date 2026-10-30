# RR-01 — The Safety gate drops a redirection only when its target ends the word

ID: RR-01
Status: ready-for-agent
Type: bug
Priority: unprioritized
Created: 2026-10-30
Blocked by: none
Spec: [Rust rewrite](../README.md)

## Why
`harmless_at` in `dioxus/tools/safety-rules/src/shell.rs` drops what it takes
for a harmless redirection (`2>&1`, `>/dev/null`, `&>/dev/null`) before the
rules judge a command. It matches only a prefix, so the word that follows is
dropped with it:

- `hg status > /dev/nullX` drops `> /dev/null`; the rules see `hg status X`,
  while the shell writes to the file `/dev/nullX`.
- `hg status 2>&1x` drops `2>&1` the same way.

A write the gate should see as "a file redirection, never allowed by a
pattern" is judged as if it were not there. Exploiting it is narrow (`/dev` is
not writable by a user, and `/dev/null/…` is not a directory), but the gate
must not hide a write. Found by an automated security review on 2026-10-30.

## What
A redirection counts as harmless only when its fd number or `/dev/null` is
followed by whitespace, a separator (`;`, `|`, `&`) or the end of the text.
Everything else stays in the command and is judged.

## How
- A red test in `dioxus/tools/safety-rules/tests/rules.rs`: each of
  `> /dev/nullX`, `&>/dev/null.log`, `>/dev/null/x`, `2>&1x`, `>&1.out` reads
  as unvouched; `>/dev/null 2>&1` and `2>&1; … >/dev/null` stay allowed.
- In `harmless_at`, an `ends_word` check on the rest after the fd digits and
  after `/dev/null`. A word ends where the shell ends it: the end of the text,
  space, tab, newline, `;`, `|`, `&` or `)`. Not Rust's `char::is_whitespace`,
  which also takes `\r`, vertical tab, form feed and a no-break space that the
  shell does not split on; `>&1\u{a0}x`, `>&1\u{c}x` and `>/dev/null\r` must
  read as unvouched too.
- A start is on branch `brian/safety-redirect-boundary` (`80130c5fb`): the
  test and the fix, with the new test seen red before the fix and not yet run
  green or against the whole crate. Its `ends_word` still uses
  `is_whitespace`, which a second security review flagged; narrow it as above.

## Comments

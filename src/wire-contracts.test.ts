import { readFileSync } from "node:fs"
import { describe, expect, test } from "bun:test"

import { DAEMON_STATUS_ISSUE_WIRE_MESSAGES } from "./wire-vocabulary"

/* The Rust shell knows almost no schema, and that is on purpose: `uds.rs` moves
   bytes and `canvas_stream.rs` moves frames, neither knowing a field name. Two
   contracts are the exception, and both compare exact sentences across the
   language boundary:

   1. `src-tauri/src/daemon.rs` accepts a running-but-degraded daemon as a valid
      identity only when its health `(code, message)` PAIR is one of three exact
      pairings. TypeScript owns those bytes in `wire-vocabulary.ts`.
   2. `src-tauri/src/attachment.rs` owns `ATTACHMENT_UNAVAILABLE_MESSAGE` and
      writes it; `ui/src/tauri-client.ts` accepts the attachment failure event
      only on an exact match.

   Neither gate can see the other's language. `bun test` stays green when Rust
   is reworded and `cargo test` stays green when TypeScript is, and the person
   doing the rewording sees nothing at all — the first symptom is Tend failing
   to tell a live-but-degraded daemon from a stale socket, or a terminal failure
   that never gets recognised as the failure it is.

   Single-sourcing the vocabulary made this *more* likely, not less: rewording a
   sentence used to mean touching three to five files, and that friction was the
   only thing likely to surface the Rust copy. So this suite reads the Rust
   sources and compares. Its mirror lives on the Rust side
   (`src-tauri/src/wire_vocabulary.rs`) so the same drift is caught by whichever
   gate the person happens to run.

   Every parser here fails loudly when it cannot find what it came for. A
   ratchet that silently finds nothing is worse than no ratchet, because it
   reports green. */

const rustSource = (name: string): string =>
  readFileSync(new URL(`../src-tauri/src/${name}`, import.meta.url), "utf8")

const rendererSource = (name: string): string =>
  readFileSync(new URL(`../ui/src/${name}`, import.meta.url), "utf8")

const kebabCase = (variant: string): string =>
  variant
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .toLowerCase()

/* Rust escapes `\` and `"` inside a string literal the same way JSON does, and
   the sentences under test use neither — but a parser that stops at the first
   backslash would quietly truncate a future one, so it handles both. */
const rustStringLiteral = String.raw`"((?:[^"\\]|\\.)*)"`

const unescapeRust = (literal: string): string =>
  literal.replace(/\\(.)/g, "$1")

/**
 * The `(code, message)` rows of `daemon.rs`'s `HEALTH_ISSUE_WIRE_MESSAGES`,
 * keyed by the kebab-case name serde puts on the wire.
 */
const daemonHealthPairs = (): Record<string, string> => {
  const source = rustSource("daemon.rs")
  const table =
    /const HEALTH_ISSUE_WIRE_MESSAGES\s*:[^=]*=\s*\[([\s\S]*?)\]\s*;/.exec(source)
  if (table === null) {
    throw new Error(
      "src-tauri/src/daemon.rs no longer declares HEALTH_ISSUE_WIRE_MESSAGES. " +
        "has_valid_health_identity compares those exact (code, message) pairs " +
        "against what a daemon sends, so this ratchet has to be repointed at " +
        "wherever they moved — not deleted.",
    )
  }
  const pairs = [
    ...table[1]!.matchAll(
      new RegExp(
        String.raw`HealthIssueCode::(\w+)\s*,\s*` + rustStringLiteral,
        "g",
      ),
    ),
  ]
  if (pairs.length === 0) {
    throw new Error(
      "HEALTH_ISSUE_WIRE_MESSAGES in src-tauri/src/daemon.rs no longer reads as " +
        "(HealthIssueCode::Variant, \"sentence\") rows, so this ratchet can no " +
        "longer see what Rust compares against.",
    )
  }
  return Object.fromEntries(
    pairs.map((pair) => [kebabCase(pair[1]!), unescapeRust(pair[2]!)]),
  )
}

const attachmentSentence = (): string => {
  const declaration = new RegExp(
    String.raw`const ATTACHMENT_UNAVAILABLE_MESSAGE\s*:\s*&str\s*=\s*` +
      rustStringLiteral,
  ).exec(rustSource("attachment.rs"))
  if (declaration === null) {
    throw new Error(
      "src-tauri/src/attachment.rs no longer declares " +
        "ATTACHMENT_UNAVAILABLE_MESSAGE. Rust writes that sentence and " +
        "ui/src/tauri-client.ts accepts the attachment failure event only on an " +
        "exact match, so this ratchet has to be repointed — not deleted.",
    )
  }
  return unescapeRust(declaration[1]!)
}

/** Every attachment sentence the renderer spells out, with the file it is in. */
const rendererAttachmentSentences = (): ReadonlyArray<
  readonly [string, string]
> => {
  const found: Array<readonly [string, string]> = []
  for (const name of ["tauri-client.ts", "client.ts"]) {
    for (const match of rendererSource(name).matchAll(
      /"(The Tend session attachment[^"]*)"/g,
    )) {
      found.push([`ui/src/${name}`, match[1]!] as const)
    }
  }
  if (found.length === 0) {
    throw new Error(
      "neither ui/src/tauri-client.ts nor ui/src/client.ts spells an attachment " +
        "sentence any more, so this ratchet can no longer see what the renderer " +
        "compares against.",
    )
  }
  return found
}

describe("the two schemas the Rust shell does know", () => {
  test("daemon.rs pairs each health issue code with the vocabulary's sentence", () => {
    expect(daemonHealthPairs()).toEqual({ ...DAEMON_STATUS_ISSUE_WIRE_MESSAGES })
  })

  // Rust owns this one, so the comparison runs the other way: whatever
  // attachment.rs declares is what every renderer copy has to say.
  test("every renderer copy of the attachment sentence is attachment.rs's", () => {
    const owned = attachmentSentence()
    for (const [file, sentence] of rendererAttachmentSentences()) {
      expect([file, sentence]).toEqual([file, owned])
    }
  })
})

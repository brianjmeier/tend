import { readFileSync } from "node:fs"
import { mkdir, mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, test } from "bun:test"
import { Effect } from "effect"

import { startTendDaemon } from "./index"
import {
  DAEMON_STATUS_ISSUE_WIRE_MESSAGES,
  isBuildIdentity,
  TEND_BUILD_ID,
} from "./wire-vocabulary"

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

   This file and `src-tauri/src/wire_vocabulary.rs` are deliberately a pair, and
   collapsing them would undo the point. They assert overlapping facts and look
   like duplication to anyone counting lines. Each gate has to catch its own
   direction: whoever rewords a `.ts` file runs `bun`, whoever rewords a `.rs`
   file runs `cargo`, and a single ratchet leaves the other language's edit
   unguarded — which is exactly what happened to the single-sided pin this
   repository already had. The duplication is the mechanism, not an accident of
   it.

   Every parser here fails loudly when it cannot find what it came for. A
   ratchet that silently finds nothing is worse than no ratchet, because it
   reports green. */

const rustSource = (name: string): string =>
  readFileSync(new URL(`../src-tauri/src/${name}`, import.meta.url), "utf8")

/* Comments are stripped before anything is matched, and that is load-bearing
   rather than tidy. `rendererAttachmentSentences` reports "the renderer spells
   no attachment sentence at all" when it finds none — so with comments in
   scope, deleting the renderer's real comparison and leaving a comment that
   quotes the sentence kept this suite green while nothing compared anything.
   Verified by doing exactly that: the guard stayed green until this line
   existed. `rustStructFields` already excluded `//` lines for the same reason;
   this extends the care to the other direction. */
const withoutComments = (source: string): string =>
  source
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/(^|[^:])\/\/[^\n]*/gm, "$1")

const rendererSource = (name: string): string =>
  withoutComments(
    readFileSync(new URL(`../ui/src/${name}`, import.meta.url), "utf8"),
  )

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

/**
 * The `#[serde(...)]` field names of a Rust struct, in declaration order, with
 * `rename_all = "camelCase"` applied — the exact keys the shell will accept.
 */
const rustStructFields = (name: string): readonly string[] => {
  const declaration = new RegExp(
    String.raw`struct ${name}\s*\{([\s\S]*?)\n\}`,
  ).exec(rustSource("daemon.rs"))
  if (declaration === null) {
    throw new Error(
      `src-tauri/src/daemon.rs no longer declares \`struct ${name}\`. That ` +
        "struct decodes /v1/health with `deny_unknown_fields`, so this ratchet " +
        "has to be repointed at wherever it moved — not deleted.",
    )
  }
  const fields = [
    ...declaration[1]!.matchAll(/^\s*(?!\/\/)([a-z][a-z0-9_]*)\s*:/gm),
  ].map((field) =>
    field[1]!.replace(/_([a-z0-9])/g, (_, character: string) =>
      character.toUpperCase(),
    ),
  )
  if (fields.length === 0) {
    throw new Error(
      `no fields could be read out of \`struct ${name}\` in ` +
        "src-tauri/src/daemon.rs, so this ratchet can no longer see what the " +
        "shell accepts.",
    )
  }
  return fields
}

/** The shared verdict table, and the guard that it still has teeth. */
const buildIdentityCases = (): ReadonlyArray<{
  readonly value: string
  readonly accepted: boolean
}> => {
  const parsed: unknown = JSON.parse(
    readFileSync(new URL("./build-identity-cases.json", import.meta.url), "utf8"),
  )
  const cases =
    typeof parsed === "object" && parsed !== null && "cases" in parsed
      ? (parsed as { cases: ReadonlyArray<{ value: string; accepted: boolean }> })
          .cases
      : []
  if (
    cases.length === 0 ||
    !cases.some((entry) => entry.accepted) ||
    !cases.some((entry) => !entry.accepted)
  ) {
    throw new Error(
      "src/build-identity-cases.json must carry cases of both verdicts. A table " +
        "with only accepts, only rejects, or nothing at all agrees with any " +
        "implementation and pins none.",
    )
  }
  return cases
}

describe("the build a daemon says it is", () => {
  /* The rule is implemented twice, once per language, and the two decide
     different things with the same answer: Rust gates whether the shell joins a
     daemon at all, TypeScript gates whether the renderer calls its hello corrupt
     or names it as skew. Nothing pinned them together until this — the §6
     ratchets were built against the daemon-status sentences and the attachment
     sentence, both of which predate the fingerprint, so the rule added
     afterwards went in unguarded.

     The pin is on verdicts rather than on source text, deliberately. A text
     match is what disarmed the last cross-language pin here: the file still
     contained the literal, inside a comment explaining why it was wrong. */
  test("TypeScript returns the shared table's verdict for every case", () => {
    for (const { value, accepted } of buildIdentityCases()) {
      expect({ value, accepted: isBuildIdentity(value) }).toEqual({
        value,
        accepted,
      })
    }
  })

  /* The fingerprint is only worth carrying while it moves when a build moves,
     and the one thing in this repository that already marks a release is the
     application version. Pinning them together means bumping the version bumps
     the build identity — and, just as importantly, that the constant cannot be
     edited on its own into something no build ever answers with. */
  test("the build identity is the application's version", () => {
    const configuration: unknown = JSON.parse(
      readFileSync(
        new URL("../src-tauri/tauri.conf.json", import.meta.url),
        "utf8",
      ),
    )
    const version =
      typeof configuration === "object" &&
      configuration !== null &&
      "version" in configuration
        ? configuration.version
        : undefined
    expect(version).toBe(TEND_BUILD_ID)
  })
})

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

  /* The health structs carry `deny_unknown_fields`, which turns a field the
     daemon *gains* into a hard decode failure rather than something ignored:
     `probe_tend_health` answers Ambiguous, the ensure loop refuses to join, and
     Tend reports its own perfectly healthy daemon as unavailable. Every fixture
     on the Rust side is hand-written to match the struct, so `cargo test` is
     structurally incapable of noticing — it would go green while the
     application could not start.

     This is the only assertion in the suite that runs a real daemon, and that
     is the point: the keys under test are the ones a daemon actually answers
     with, not the ones anyone believed it answers with. */
  test("the health keys a real daemon answers with are the ones Rust accepts", async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-wire-contract-"))
    try {
      const contextsDirectory = join(root, "contexts")
      await mkdir(contextsDirectory)
      const health = await Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const socketPath = join(root, "tend.sock")
            yield* startTendDaemon({
              contextsDirectory,
              daemonInstanceId: "daemon-wire-contract",
              registryPath: join(root, "sessions.json"),
              repositoryPath: root,
              sessions: {
                transport: {
                  create: () => Effect.void,
                  list: Effect.succeed(new Set<string>()),
                },
              },
              socketPath,
            })
            return yield* Effect.promise(() =>
              fetch("http://localhost/v1/health", { unix: socketPath }).then(
                (response) => response.json() as Promise<Record<string, unknown>>,
              ),
            )
          }),
        ),
      )

      expect(Object.keys(health).sort()).toEqual(
        [...rustStructFields("AvailableHealth")].sort(),
      )
      // The daemon's unavailable body is its available one plus the issue, and
      // Rust's second struct has to admit exactly that.
      expect([...rustStructFields("UnavailableHealth")].sort()).toEqual(
        [...rustStructFields("AvailableHealth"), "issue"].sort(),
      )
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})

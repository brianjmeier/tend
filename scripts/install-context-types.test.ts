import { afterAll, beforeAll, expect, test } from "bun:test"
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, relative, resolve } from "node:path"
import ts from "typescript"
import { createContextSourceFingerprinter } from "../src/context-module"
import {
  installContextTypes,
  TSCONFIG_OWNERSHIP_MARKER,
  VENDOR_MARKER_FILENAME,
  type ContextTypesInstallation,
} from "./install-context-types"

const repositoryRoot = resolve(import.meta.dir, "..")

/* What an author writes on day one, and every part of it is a claim about the
   generated tree: `tend` is a package with the context surface behind it,
   `effect` resolves beside it, `node:*` and `Bun` are both in scope, and
   `supervisedLoop` — the newest thing on the surface — came along with the
   declaration emit rather than needing a hand-written line somewhere. */
const SAMPLE_CONTEXT = `import { join } from "node:path"
import { Effect } from "effect"
import { defineContext, supervisedLoop } from "tend"
import type { ContextPresentationStatus } from "tend"

const statusFor = (failures: number): ContextPresentationStatus =>
  failures === 0
    ? { text: "Watching", tone: "positive" }
    : { text: \`poll failed ×\${failures}\`, tone: "critical" }

export default defineContext({
  id: "sample",
  title: "Sample",
  setup: (toolkit) =>
    toolkit.run(
      supervisedLoop(
        Effect.sync(() => join(Bun.env.HOME ?? "/tmp", "sample")),
        {
          interval: "30 seconds",
          report: ({ consecutiveFailures }) =>
            toolkit.setPresentation({ status: statusFor(consecutiveFailures) }),
        },
      ),
      { label: "poll something" },
    ),
})
`

/* And what the same author writes on day two: the region's own view. Every part
   of this is a claim too — `tend/ui` resolves as a subpath of the generated
   package, `react` and its JSX types are in scope, and the components carry the
   props the library actually declares. */
const SAMPLE_VIEW = `import { useMemo } from "react"
import { Chip, SessionCard, SessionList, useContextView } from "tend/ui"

export default function SampleView() {
  const { name, sessions, data } = useContextView()
  const lanes = useMemo(
    () => (data as { readonly lanes?: readonly string[] } | undefined)?.lanes ?? [],
    [data],
  )
  return (
    <SessionList>
      <p>{name} · {lanes.join(", ")}</p>
      {sessions.map((session) => (
        <SessionCard
          key={session.id}
          session={session}
          trailing={<Chip tone="positive">ready</Chip>}
        />
      ))}
    </SessionList>
  )
}
`

let root = ""
let installation: ContextTypesInstallation

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "tend-context-types-"))
  /* The contexts directory the installer writes *beside* — populated first, so
     every later assertion about it is about a directory that was already
     there. The starter is copied in exactly as the README says to install it. */
  await mkdir(join(root, "contexts", "sample"), { recursive: true })
  await writeFile(
    join(root, "contexts", "sample", "tend.context.ts"),
    SAMPLE_CONTEXT,
  )
  await writeFile(
    join(root, "contexts", "sample", "tend.view.tsx"),
    SAMPLE_VIEW,
  )
  await mkdir(join(root, "contexts", "starter"), { recursive: true })
  await writeFile(
    join(root, "contexts", "starter", "tend.context.ts"),
    await readFile(
      join(repositoryRoot, "examples", "contexts", "starter", "tend.context.ts"),
      "utf8",
    ),
  )
  installation = await installContextTypes({ root, repositoryRoot })
})

/**
 * Every test here either copies ~700 files or builds a TypeScript program over
 * the result, and both are under a second warm. Cold is another matter: the
 * first run on a machine that has never read `node_modules/effect` was measured
 * at over two minutes, all of it in the filesystem, which is a real thing that
 * happens on a fresh clone and not a reason to fail. Hence a ceiling that
 * catches a hang and forgives a cold disk.
 */
const SLOW_ON_A_COLD_DISK = 300_000

afterAll(async () => {
  await rm(root, { recursive: true, force: true })
})

const describeDiagnostic = (diagnostic: ts.Diagnostic): string => {
  const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, " ")
  if (diagnostic.file === undefined || diagnostic.start === undefined) {
    return message
  }
  const { line } = diagnostic.file.getLineAndCharacterOfPosition(
    diagnostic.start,
  )
  return `${relative(root, diagnostic.file.fileName)}:${line + 1} ${message}`
}

/**
 * The whole promise of this script in one function: read the generated
 * `tsconfig.json` the way an editor's language service reads it, build the
 * program it describes, and report everything TypeScript has to say.
 *
 * It deliberately does not compile the sample against the *repository* — that
 * would prove the repo typechecks, which `check-types` already does. It
 * compiles it against the vendored tree alone, from the config file the script
 * wrote, so a missing package, a `paths` entry that only works from inside the
 * repo, or a `tend` package.json that points at nothing all fail here.
 */
const diagnosticsUnderGeneratedConfig = (): readonly string[] => {
  const host: ts.ParseConfigFileHost = {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic: (diagnostic) => {
      throw new Error(describeDiagnostic(diagnostic))
    },
  }
  const parsed = ts.getParsedCommandLineOfConfigFile(
    installation.tsconfigPath,
    {},
    host,
  )
  if (parsed === undefined) {
    throw new Error("the generated tsconfig.json could not be read")
  }
  const program = ts.createProgram({
    rootNames: parsed.fileNames,
    options: parsed.options,
  })
  return [...parsed.errors, ...ts.getPreEmitDiagnostics(program)].map(
    describeDiagnostic,
  )
}

const manifestOf = async (
  directory: string,
): Promise<readonly string[]> => {
  const entries: string[] = []
  const visit = async (current: string): Promise<void> => {
    const found = await readdir(current, { withFileTypes: true })
    found.sort((left, right) => left.name.localeCompare(right.name))
    for (const entry of found) {
      const path = join(current, entry.name)
      if (entry.isDirectory()) {
        await visit(path)
      } else {
        entries.push(
          `${relative(directory, path)} ${(await stat(path)).size}`,
        )
      }
    }
  }
  await visit(directory)
  return entries
}

test("a context written against the generated tree typechecks with nothing to say", () => {
  // Both files: the sample above, and the starter as shipped — which is the
  // manual smoke ("copy the starter in, run the script, watch the editor") made
  // into something that runs on every commit.
  expect(diagnosticsUnderGeneratedConfig()).toEqual([])
}, SLOW_ON_A_COLD_DISK)

test("the installation names what it wrote, and the vendored tree carries its marker", async () => {
  expect(installation.root).toBe(root)
  expect(installation.tsconfig).toBe("written")
  expect(installation.packages.map(({ name }) => name)).toEqual([
    "tend",
    "effect",
    "@types/bun",
    "bun-types",
    "@types/node",
    "undici-types",
    "@types/react",
    "@types/react-dom",
    "csstype",
  ])
  // Every package brought something; a silent zero would be a tree that
  // typechecks only because `skipLibCheck` forgave it.
  for (const { name, files } of installation.packages) {
    expect({ name, empty: files === 0 }).toEqual({ name, empty: false })
  }
  expect(
    await readFile(
      join(installation.vendorDirectory, VENDOR_MARKER_FILENAME),
      "utf8",
    ),
  ).toContain("take ownership")
  // `tend` is generated, not copied, so the newest thing on the surface has to
  // be in it without anyone having listed it.
  expect(
    await readFile(
      join(installation.vendorDirectory, "tend", "context-surface.d.ts"),
      "utf8",
    ),
  ).toContain("supervisedLoop")
  // And the emitted declarations still say `"effect"`, which is the only reason
  // the vendored sibling is worth vendoring.
  expect(
    await readFile(
      join(installation.vendorDirectory, "tend", "context.d.ts"),
      "utf8",
    ),
  ).toContain('from "effect"')
  // `tend/ui` is the second emit, and the package's own exports map is what
  // makes the subpath resolve.
  expect(
    await readFile(
      join(installation.vendorDirectory, "tend", "ui", "src", "tend-ui.d.ts"),
      "utf8",
    ),
  ).toContain("SessionCard")
  expect(
    JSON.parse(
      await readFile(
        join(installation.vendorDirectory, "tend", "package.json"),
        "utf8",
      ),
    ).exports["./ui"],
  ).toEqual({ types: "./ui/src/tend-ui.d.ts" })
})

test("nothing it writes lands anywhere the daemon looks", async () => {
  const contextsDirectory = join(root, "contexts")
  const before = await manifestOf(contextsDirectory)
  const fingerprintSources = createContextSourceFingerprinter()
  const starterDirectory = join(contextsDirectory, "starter")
  const fingerprintBefore = await fingerprintSources(starterDirectory)

  await installContextTypes({ root, repositoryRoot })

  /* Discovery lists `contexts/` one level deep and takes the directories with a
     `tend.context.ts` in them; the fingerprinter walks one context's own
     directory. Both are answered by the same fact — everything this script
     writes is a *sibling* of `contexts/`, so a reload loop asking "did anything
     change" several times a second never sees a byte of it. */
  expect(await manifestOf(contextsDirectory)).toEqual(before)
  expect(await fingerprintSources(starterDirectory)).toBe(fingerprintBefore)
  for (const path of [installation.tsconfigPath, installation.vendorDirectory]) {
    expect({ path, insideContexts: !relative(contextsDirectory, path).startsWith("..") }).toEqual({
      path,
      insideContexts: false,
    })
  }
}, SLOW_ON_A_COLD_DISK)

test("running it again writes the same tree", async () => {
  const before = await manifestOf(root)

  const second = await installContextTypes({ root, repositoryRoot })

  expect(await manifestOf(root)).toEqual(before)
  expect(second.packages).toEqual(installation.packages)
}, SLOW_ON_A_COLD_DISK)

test("a tsconfig whose marker was deleted belongs to whoever deleted it", async () => {
  const owned = '{ "compilerOptions": { "strict": false } }\n'
  await writeFile(installation.tsconfigPath, owned)

  const result = await installContextTypes({ root, repositoryRoot })

  expect(result.tsconfig).toBe("kept")
  expect(await readFile(installation.tsconfigPath, "utf8")).toBe(owned)
}, SLOW_ON_A_COLD_DISK)

test("a tsconfig that still carries the marker is rewritten, drift and all", async () => {
  await writeFile(
    installation.tsconfigPath,
    `// ${TSCONFIG_OWNERSHIP_MARKER}\n{ "compilerOptions": { "strict": false } }\n`,
  )

  const result = await installContextTypes({ root, repositoryRoot })

  expect(result.tsconfig).toBe("written")
  const rewritten = await readFile(installation.tsconfigPath, "utf8")
  expect(rewritten.split("\n", 1)[0]).toBe(`// ${TSCONFIG_OWNERSHIP_MARKER}`)
  expect(rewritten).toContain('"strict": true')
  expect(rewritten).toContain('"contexts/**/*"')
  // A view is a `.tsx` file, so the config an editor reads has to know JSX.
  expect(rewritten).toContain('"jsx": "react-jsx"')
  expect(rewritten).toContain('"profiles/**/*"')
}, SLOW_ON_A_COLD_DISK)

test("a node_modules it did not write is refused rather than deleted", async () => {
  const other = await mkdtemp(join(tmpdir(), "tend-context-types-other-"))
  try {
    const theirs = join(other, "node_modules", "something")
    await mkdir(theirs, { recursive: true })
    await writeFile(join(theirs, "index.js"), "// not ours\n")

    const failure = await installContextTypes({
      root: other,
      repositoryRoot,
    }).then(
      () => undefined,
      (error: unknown) => String(error),
    )

    expect(failure).toContain(VENDOR_MARKER_FILENAME)
    // Refused means still there — the point of the guard is the bytes, not the
    // sentence.
    expect(await readFile(join(theirs, "index.js"), "utf8")).toBe("// not ours\n")
  } finally {
    await rm(other, { recursive: true, force: true })
  }
}, SLOW_ON_A_COLD_DISK)

import { mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { dirname, join, posix, resolve } from "node:path"

export type ContextSourceBundle = {
  readonly version: 1
  readonly files: readonly {
    readonly path: string
    readonly utf8: string
  }[]
  readonly initialCopies: readonly {
    readonly sourcePrefix: string
    readonly destination: {
      readonly root: "contexts" | "examples"
      readonly path: string
    }
  }[]
  readonly configuration: {
    readonly path: string
    readonly slots: readonly {
      readonly placeholder: string
      readonly value: "examplesRoot" | "draftsRoot"
    }[]
  }
}

const contextFiles = {
  "context-builder": [
    "README.md", "builder.ts", "compile.ts", "configuration.ts", "guidance.ts",
    "publications.test.ts", "publications.ts", "templates.ts", "tend.context.test.ts",
    "tend.context.ts", "tend.view.test.tsx", "tend.view.tsx", "test-dom.ts", "types.ts",
  ],
  shells: [
    "README.md", "tend.context.test.ts", "tend.context.ts", "tend.view.test.tsx",
    "tend.view.tsx", "test-dom.ts",
  ],
  "pr-babysitters": [
    "README.md", "command.ts", "display-name.ts", "github-data.ts", "github.test.ts",
    "github.ts", "tend.context.test.ts", "tend.context.ts", "tend.view.test.tsx",
    "tend.view.tsx", "test-dom.ts", "types.ts",
  ],
} as const

export const contextSourceInventory = [
  "README.md",
  ...Object.entries(contextFiles).flatMap(([directory, files]) =>
    files.map((file) => `${directory}/${file}`),
  ),
  "guidance/README.md",
  "guidance/authoring.ts",
  "guidance/guidance.test.ts",
  "guidance/pairing.ts",
  "guidance/workflow.ts",
].sort()

const safeRelativePath = (path: string): boolean =>
  path.length > 0 && path === posix.normalize(path) && !path.startsWith("/") &&
  path !== ".." && !path.startsWith("../") && !path.includes("\\")

const decodeUtf8 = (bytes: Uint8Array, path: string): string => {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes)
  } catch {
    throw new Error(`Context source ${path} is not valid UTF-8.`)
  }
}

export const buildContextSourceBundle = async (
  projectRoot: string,
): Promise<Uint8Array> => {
  const files = await Promise.all(contextSourceInventory.map(async (path) => {
    if (!safeRelativePath(path)) throw new Error(`Unsafe context source path: ${path}`)
    const source = path.startsWith("guidance/")
      ? join(projectRoot, "examples", path)
      : join(projectRoot, "examples", "contexts", path)
    return { path, utf8: decodeUtf8(await readFile(source), path) }
  }))

  const bundle: ContextSourceBundle = {
    version: 1,
    files,
    initialCopies: [
      { sourcePrefix: "context-builder", destination: { root: "contexts", path: "context-builder" } },
      { sourcePrefix: "pr-babysitters", destination: { root: "examples", path: "pr-babysitters" } },
      { sourcePrefix: "shells", destination: { root: "examples", path: "shells" } },
    ],
    configuration: {
      path: "context-builder/configuration.ts",
      slots: [
        { placeholder: "__TEND_INSTALLED_DRAFTS_ROOT__", value: "draftsRoot" },
        { placeholder: "__TEND_INSTALLED_TEMPLATES_ROOT__", value: "examplesRoot" },
      ],
    },
  }
  return new TextEncoder().encode(`${JSON.stringify(bundle)}\n`)
}

export const writeContextSourceBundle = async (
  projectRoot: string,
  directory = resolve(projectRoot, "native/tend-shell/binaries/tend-context-sources"),
): Promise<void> => {
  const bytes = await buildContextSourceBundle(projectRoot)
  const bundle = JSON.parse(new TextDecoder().decode(bytes)) as ContextSourceBundle
  await rm(directory, { recursive: true, force: true })
  await mkdir(directory, { recursive: true })
  await Promise.all(bundle.files.map(async (file) => {
    const destination = join(directory, file.path)
    await mkdir(dirname(destination), { recursive: true })
    await writeFile(destination, file.utf8)
  }))
  await writeFile(join(directory, "manifest.json"), bytes)
}

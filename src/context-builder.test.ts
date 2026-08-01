import { expect, test } from "bun:test"
import { mkdir, mkdtemp, readFile, rm, stat } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { Effect, Schema } from "effect"
import { makeContextEnvironment } from "./context"
import {
  CONTEXT_BUILDER_ENTRY_FILENAME,
  CONTEXT_BUILDER_PROFILE_NAME,
  CONTEXT_BUILDER_SESSION_ID,
  CONTEXT_BUILDER_SESSION_NAME,
  ContextBuilderSessionViewSchema,
  createContextBuilderSessionLaunch,
  loadContextBuilderAdapter,
  profilesDirectoryFor,
  type ProgramLaunchAdapter,
} from "./context-builder"

test("a Context Builder session is clearly named and starts in the configured repository", () => {
  const requests: unknown[] = []
  const adapter: ProgramLaunchAdapter = {
    launch: (request) => {
      requests.push(request)
      return { executable: "example-agent", args: ["--interactive"] }
    },
  }

  const result = createContextBuilderSessionLaunch({
    adapter,
    contextsDirectory: "/Users/example/.config/tend/contexts",
    repositoryPath: "/Users/example/dev/project",
  })

  expect(result).toEqual({
    id: CONTEXT_BUILDER_SESSION_ID,
    name: CONTEXT_BUILDER_SESSION_NAME,
    cwd: "/Users/example/dev/project",
    launch: {
      executable: "example-agent",
      args: ["--interactive"],
    },
  })
  expect(requests).toHaveLength(1)
})

test("the Context Builder interviews before writing one stably identified context inside the configured directory", () => {
  let initialPrompt = ""
  const adapter: ProgramLaunchAdapter = {
    launch: (request) => {
      initialPrompt = request.initialPrompt
      return { executable: "example-agent", args: [] }
    },
  }
  const contextsDirectory = "/Users/example/.config/tend/contexts"

  createContextBuilderSessionLaunch({
    adapter,
    contextsDirectory,
    repositoryPath: "/Users/example/dev/project",
  })

  expect(initialPrompt).toContain("interview")
  expect(initialPrompt).toContain(contextsDirectory)
  expect(initialPrompt).toMatch(/write\s+files only within/)
  expect(initialPrompt).toContain("tend.context.ts")
  expect(initialPrompt).toMatch(/stable\s+declared identity/)
  expect(initialPrompt).toMatch(/must not\s+be derived from its directory/)
})

test("the Context Builder sends work that belongs elsewhere to a remote home, and never offers an SSH execution target", () => {
  let initialPrompt = ""
  const adapter: ProgramLaunchAdapter = {
    launch: (request) => {
      initialPrompt = request.initialPrompt
      return { executable: "example-agent", args: [] }
    },
  }

  createContextBuilderSessionLaunch({
    adapter,
    contextsDirectory: "/Users/example/.config/tend/contexts",
    repositoryPath: "/Users/example/dev/project",
  })

  expect(initialPrompt).not.toMatch(/ssh/i)
  expect(initialPrompt).not.toMatch(/sessionExecution/)
  expect(initialPrompt).toMatch(/Remote\s+homes/i)
  expect(initialPrompt).toMatch(/settings/i)
})

test("the Context Builder guides toward the shipped Board Agent and never writes a base prompt itself", () => {
  let initialPrompt = ""
  const adapter: ProgramLaunchAdapter = {
    launch: (request) => {
      initialPrompt = request.initialPrompt
      return { executable: "example-agent", args: [] }
    },
  }

  createContextBuilderSessionLaunch({
    adapter,
    contextsDirectory: "/Users/example/.config/tend/contexts",
    repositoryPath: "/Users/example/dev/project",
  })

  // It knows the pattern exists and where the shipped one lives.
  expect(initialPrompt).toContain("board-agent")
  expect(initialPrompt).toContain("boardAgentBasePrompt")
  expect(initialPrompt).toContain("boardAgentSkills")
  // And it is told, in as many words, not to compose one on the spot. This is
  // the binding half: docs/context-tools-and-companions.md §2 — Tend provides
  // the default, the skills and the best practices, and the builder guides
  // rather than deciding them mid-interview.
  expect(initialPrompt).toMatch(/never (write|invent|compose|improvise)/i)
  // A companion is opt-in, not something every context grows.
  expect(initialPrompt).toMatch(/only if|when the user wants|not every/i)
})

test("the Context Builder offers the quick path before it designs anything", () => {
  let initialPrompt = ""
  createContextBuilderSessionLaunch({
    adapter: {
      launch: (request) => {
        initialPrompt = request.initialPrompt
        return { executable: "example-agent", args: [] }
      },
    },
    contextsDirectory: "/Users/example/.config/tend/contexts",
    repositoryPath: "/Users/example/dev/project",
  })

  // A small context is a copy, not a design — and the interview for one is
  // short on purpose. Fifteen minutes is the whole point of ticket 11.
  expect(initialPrompt).toContain("examples/contexts/starter")
  expect(initialPrompt).toMatch(/at most three questions/i)
  expect(initialPrompt).toMatch(/neither a companion nor a board/i)
  // And it is offered early: an author sent to the starter after four questions
  // about companions has already lost the fifteen minutes.
  expect(initialPrompt.indexOf("examples/contexts/starter")).toBeLessThan(
    initialPrompt.indexOf("board-agent"),
  )
})

test("the Context Builder says where shared plumbing goes without inventing a mechanism for it", () => {
  let initialPrompt = ""
  createContextBuilderSessionLaunch({
    adapter: {
      launch: (request) => {
        initialPrompt = request.initialPrompt
        return { executable: "example-agent", args: [] }
      },
    },
    contextsDirectory: "/Users/example/.config/tend/contexts",
    repositoryPath: "/Users/example/dev/project",
  })

  // The import root is a relative path and nothing else. Ticket 11's spec is
  // "docs only": no registry, no manifest, and no launch helpers on the tend
  // surface, because sessions are program-agnostic.
  expect(initialPrompt).toContain("../../profiles/")
  expect(initialPrompt).toMatch(/no registry, no manifest/i)
  expect(initialPrompt).toMatch(/program-agnostic/i)
})

test("the Context Builder sends a watcher to supervisedLoop rather than to a catch-all", () => {
  let initialPrompt = ""
  createContextBuilderSessionLaunch({
    adapter: {
      launch: (request) => {
        initialPrompt = request.initialPrompt
        return { executable: "example-agent", args: [] }
      },
    },
    contextsDirectory: "/Users/example/.config/tend/contexts",
    repositoryPath: "/Users/example/dev/project",
  })

  expect(initialPrompt).toContain("supervisedLoop")
  expect(initialPrompt).toContain("pr-babysitters")
  // The label is the half that makes a dead behavior say which one it was.
  expect(initialPrompt).toMatch(/label/)
  expect(initialPrompt).toMatch(/never write that loop by hand/i)
})

test("everything the Context Builder points an author at actually exists", async () => {
  /*
   * The prompt names a directory and two exports. Nothing else connects those
   * names to the package that defines them, so a rename in
   * examples/contexts/board-agent would leave the builder confidently sending
   * every future author to a symbol that is gone — and no test would notice,
   * because a prompt is a string and strings always pass.
   */
  let initialPrompt = ""
  createContextBuilderSessionLaunch({
    adapter: {
      launch: (request) => {
        initialPrompt = request.initialPrompt
        return { executable: "example-agent", args: [] }
      },
    },
    contextsDirectory: "/Users/example/.config/tend/contexts",
    repositoryPath: "/Users/example/dev/project",
  })

  const packagePath = join(
    import.meta.dir,
    "..",
    "examples",
    "contexts",
    "board-agent",
    "board-agent.ts",
  )
  const source = await readFile(packagePath, "utf8")

  for (const name of ["boardAgentBasePrompt", "boardAgentSkills"]) {
    expect({ name, promptNamesIt: initialPrompt.includes(name) }).toEqual({
      name,
      promptNamesIt: true,
    })
    expect({ name, packageExportsIt: source.includes(`export const ${name}`) }).toEqual({
      name,
      packageExportsIt: true,
    })
  }
  // And the directory it sends people to is really there.
  expect(await stat(dirname(packagePath)).then(() => "present", () => "missing")).toBe(
    "present",
  )

  // The same hazard, for the three names ticket 11 added. The starter is
  // pointed at by path and copied verbatim, so its entry file has to exist and
  // not merely its directory.
  const examples = join(import.meta.dir, "..", "examples", "contexts")
  for (const path of [
    join(examples, "starter", "tend.context.ts"),
    join(examples, "pr-babysitters"),
  ]) {
    expect({
      path,
      present: await stat(path).then(() => true, () => false),
    }).toEqual({ path, present: true })
  }

  // `supervisedLoop` is named as something a context imports from `tend`, which
  // is true only while the context surface exports it as a value — a type
  // export would leave every context the builder writes dying in the daemon.
  const surface = await readFile(
    join(import.meta.dir, "context-surface.ts"),
    "utf8",
  )
  expect(initialPrompt).toContain("supervisedLoop")
  expect(surface).toContain('export { supervisedLoop } from "./supervised-loop"')
})

test("the profiles directory is the sibling of the contexts directory, not a setting", () => {
  expect(profilesDirectoryFor("/Users/example/.config/tend/contexts")).toBe(
    "/Users/example/.config/tend/profiles",
  )
})

/** A profiles directory holding whatever the caller wants at the entry path. */
const withBuilderProfile = async <A>(
  source: string | undefined,
  use: (options: {
    readonly environment: ReturnType<typeof makeContextEnvironment>
    readonly entryPath: string
    readonly profilesDirectory: string
  }) => Promise<A>,
): Promise<A> => {
  const root = await mkdtemp(join(tmpdir(), "tend-builder-profile-"))
  const profilesDirectory = join(root, "profiles")
  const entryPath = join(
    profilesDirectory,
    CONTEXT_BUILDER_PROFILE_NAME,
    CONTEXT_BUILDER_ENTRY_FILENAME,
  )
  try {
    if (source !== undefined) {
      await mkdir(dirname(entryPath), { recursive: true })
      await Bun.write(entryPath, source)
    }
    return await use({
      entryPath,
      environment: makeContextEnvironment(join(root, "state")),
      profilesDirectory,
    })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

test("an installation with no builder profile has no Context Builder, and says which", async () => {
  await withBuilderProfile(undefined, async ({ entryPath, ...options }) => {
    const failure = await Effect.runPromise(
      loadContextBuilderAdapter(options).pipe(Effect.flip),
    )

    expect(failure.code).toBe("context-builder-unavailable")
    // The path is the actionable half: the fix is a directory, and this names it.
    expect(failure.detail).toContain(entryPath)
  })
})

test("a builder profile that does not build fails as broken rather than as absent, carrying the bundler's sentence", async () => {
  await withBuilderProfile(
    `import { missingHelper } from "./nothing-here"
     export default { launch: () => missingHelper() }
    `,
    async ({ entryPath: _entryPath, ...options }) => {
      const failure = await Effect.runPromise(
        loadContextBuilderAdapter(options).pipe(Effect.flip),
      )

      expect(failure.code).toBe("context-builder-load-failed")
      expect(failure.detail).toContain("nothing-here")
    },
  )
})

test("a builder profile whose top level throws fails as broken, saying what it threw", async () => {
  await withBuilderProfile(
    `throw new Error("the builder profile is half-written")
     export default { launch: () => ({ executable: "never", args: [] }) }
    `,
    async ({ entryPath: _entryPath, ...options }) => {
      const failure = await Effect.runPromise(
        loadContextBuilderAdapter(options).pipe(Effect.flip),
      )

      expect(failure.code).toBe("context-builder-load-failed")
      expect(failure.detail).toContain("half-written")
    },
  )
})

test("a builder profile that exports something other than an adapter is refused by name", async () => {
  await withBuilderProfile(
    `export default { launch: "not a function" }`,
    async ({ entryPath: _entryPath, ...options }) => {
      const failure = await Effect.runPromise(
        loadContextBuilderAdapter(options).pipe(Effect.flip),
      )

      expect(failure.code).toBe("context-builder-load-failed")
      expect(failure.detail).toContain(CONTEXT_BUILDER_ENTRY_FILENAME)
    },
  )
})

test("a builder profile's adapter is what the Context Builder launches", async () => {
  await withBuilderProfile(
    `export default {
       launch: ({ initialPrompt }) => ({
         executable: "/usr/bin/env",
         args: ["my-agent", initialPrompt],
         env: { MY_AGENT_PROFILE: "personal" },
       }),
     }
    `,
    async ({ entryPath: _entryPath, ...options }) => {
      const adapter = await Effect.runPromise(
        loadContextBuilderAdapter(options),
      )
      const launch = createContextBuilderSessionLaunch({
        adapter,
        contextsDirectory: "/Users/example/.config/tend/contexts",
        repositoryPath: "/Users/example/dev/project",
      })

      expect(launch.launch.executable).toBe("/usr/bin/env")
      expect(launch.launch.args[0]).toBe("my-agent")
      expect(launch.launch.args[1]).toContain("Tend's Context Builder")
      expect(launch.launch.env).toEqual({ MY_AGENT_PROFILE: "personal" })
    },
  )
})

test("a builder profile may export a function, and is told where state goes", async () => {
  await withBuilderProfile(
    `export default (tend) => ({
       launch: () => ({
         executable: "my-agent",
         args: ["--session-dir", tend.stateDirectory("context-builder")],
       }),
     })
    `,
    async ({ entryPath: _entryPath, environment, ...options }) => {
      const adapter = await Effect.runPromise(
        loadContextBuilderAdapter({ environment, ...options }),
      )

      expect(adapter.launch({ initialPrompt: "Interview me" }).args).toEqual([
        "--session-dir",
        environment.stateDirectory("context-builder"),
      ])
    },
  )
})

test("a builder profile is re-read per start, so installing one needs no restart", async () => {
  await withBuilderProfile(undefined, async ({ entryPath, ...options }) => {
    const absent = await Effect.runPromise(
      loadContextBuilderAdapter(options).pipe(Effect.flip),
    )
    expect(absent.code).toBe("context-builder-unavailable")

    await mkdir(dirname(entryPath), { recursive: true })
    await Bun.write(
      entryPath,
      `export default { launch: () => ({ executable: "installed-late", args: [] }) }`,
    )

    const adapter = await Effect.runPromise(loadContextBuilderAdapter(options))
    expect(adapter.launch({ initialPrompt: "Interview me" }).executable).toBe(
      "installed-late",
    )
  })
})

test("the public Context Builder view exposes only safe attachment metadata", async () => {
  const decode = Schema.decodeUnknown(ContextBuilderSessionViewSchema)

  await expect(
    Effect.runPromise(
      decode(
        {
          id: CONTEXT_BUILDER_SESSION_ID,
          name: CONTEXT_BUILDER_SESSION_NAME,
          attachmentId: "tend-builder-1",
        },
        { onExcessProperty: "error" },
      ),
    ),
  ).resolves.toEqual({
    id: CONTEXT_BUILDER_SESSION_ID,
    name: CONTEXT_BUILDER_SESSION_NAME,
    attachmentId: "tend-builder-1",
  })

  for (const input of [
    {
      id: CONTEXT_BUILDER_SESSION_ID,
      name: CONTEXT_BUILDER_SESSION_NAME,
      attachmentId: "unsafe/attachment",
    },
    {
      id: CONTEXT_BUILDER_SESSION_ID,
      name: CONTEXT_BUILDER_SESSION_NAME,
      attachmentId: "tend-builder-1",
      contextId: "private-runtime-control",
    },
  ]) {
    const result = await Effect.runPromise(
      decode(input, { onExcessProperty: "error" }).pipe(Effect.either),
    )
    expect(result._tag).toBe("Left")
  }
})

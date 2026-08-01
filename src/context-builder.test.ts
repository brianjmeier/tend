import { expect, test } from "bun:test"
import { readFile, stat } from "node:fs/promises"
import { dirname, join } from "node:path"
import { Effect, Schema } from "effect"
import {
  CONTEXT_BUILDER_SESSION_ID,
  CONTEXT_BUILDER_SESSION_NAME,
  ContextBuilderSessionViewSchema,
  createContextBuilderSessionLaunch,
  piContextBuilderAdapter,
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

test("the v1 adapter starts Pi with the interview prompt and Tend terminal capabilities", () => {
  const result = createContextBuilderSessionLaunch({
    contextsDirectory: "/Users/example/.config/tend/contexts",
    repositoryPath: "/Users/example/dev/project",
  })

  expect(piContextBuilderAdapter.launch({ initialPrompt: "Interview me" })).toEqual({
    executable: "pi",
    args: ["Interview me"],
    env: {
      COLORFGBG: "0;15",
      COLORTERM: "truecolor",
    },
  })
  expect(result.launch.executable).toBe("pi")
  expect(result.launch.args).toHaveLength(1)
  expect(result.launch.args[0]).toContain("Tend's Context Builder")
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

import { describe, expect, test } from "bun:test"
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { TEND_BOARD_COMMENTS_HEADER, TEND_BOARD_DELTA_HEADER, TEND_BOARD_SKILL, TEND_PAIRING_SKILL } from "./tend-board-skill"

import {
  assertEmbeddedProgramAdapterSources,
  INTERNAL_PROGRAM_ADAPTER_SOURCES,
  materializeProgramAdapters,
} from "./source"

describe("the internal program-adapter source seam", () => {
  test("prepared guidance suppresses only the shim default and removes its private marker", async () => {
    const stateDirectory = mkdtempSync(join(tmpdir(), "tend-guidance-shim-"))
    const downstream = mkdtempSync(join(tmpdir(), "tend-guidance-pi-"))
    const adapters = await materializeProgramAdapters({ stateDirectory })
    writeFileSync(join(downstream, "pi"), '#!/bin/sh\nprintf "marker=<%s>\\n" "${TEND_PI_GUIDANCE_SUPPLIED-unset}"\nprintf "arg=<%s>\\n" "$@"\n')
    chmodSync(join(downstream, "pi"), 0o700)
    const child = Bun.spawnSync([join(adapters.binDirectory, "pi"), "--skill", "/authored/custom.md"], {
      env: { PATH: `${adapters.binDirectory}:${downstream}`, TEND_PI_PARENT_PATH: downstream, TEND_PI_GUIDANCE_SUPPLIED: "1" },
      timeout: 10_000, killSignal: "SIGKILL",
    })
    expect(child.exitCode).toBe(0)
    expect(child.stdout.toString()).toBe(`marker=<unset>\narg=<--extension>\narg=<${adapters.piExtensionPath}>\narg=<--skill>\narg=</authored/custom.md>\n`)
  })

  test("materializes the exact Pi extension and a private executable shim in Tend's state root", async () => {
    const stateDirectory = mkdtempSync(join(tmpdir(), "tend-program-adapters-"))

    const materialized = await materializeProgramAdapters({ stateDirectory })

    expect(readFileSync(materialized.piExtensionPath, "utf8")).toBe(
      INTERNAL_PROGRAM_ADAPTER_SOURCES.pi.source,
    )
    expect(statSync(materialized.piExtensionPath).mode & 0o777).toBe(0o600)
    expect(statSync(materialized.binDirectory).mode & 0o777).toBe(0o700)
    expect(statSync(join(materialized.binDirectory, "pi")).mode & 0o777).toBe(
      0o700,
    )
  })

  test("a daemon that knows how to re-enter itself leaves a private `tend` launcher beside `pi`", async () => {
    const stateDirectory = mkdtempSync(join(tmpdir(), "tend-program-adapters-"))

    const materialized = await materializeProgramAdapters({
      stateDirectory,
      cliLaunch: ["/opt/tend/bun-runtime", "/opt/tend/it's the bundle.mjs"],
    })

    const launcher = join(materialized.binDirectory, "tend")
    expect(statSync(launcher).mode & 0o777).toBe(0o700)
    expect(readFileSync(launcher, "utf8")).toBe(
      `#!/bin/sh\nexec '/opt/tend/bun-runtime' '/opt/tend/it'\\''s the bundle.mjs' --cli "$@"\n`,
    )
    /* Without a launch there is no launcher — nothing pretends to be a CLI. */
    const bare = await materializeProgramAdapters({
      stateDirectory: mkdtempSync(join(tmpdir(), "tend-program-adapters-")),
    })
    expect(readdirSync(bare.binDirectory)).toEqual(["pi"])
  })

  test("an unchanged restart reuses the exact materialized adapter files", async () => {
    const stateDirectory = mkdtempSync(join(tmpdir(), "tend-program-adapters-"))
    const first = await materializeProgramAdapters({ stateDirectory })
    const extensionIdentity = statSync(first.piExtensionPath)
    const shimIdentity = statSync(join(first.binDirectory, "pi"))

    const second = await materializeProgramAdapters({ stateDirectory })

    expect(second).toEqual(first)
    expect(statSync(second.piExtensionPath).ino).toBe(extensionIdentity.ino)
    expect(statSync(join(second.binDirectory, "pi")).ino).toBe(
      shimIdentity.ino,
    )
  })

  test("refuses a linked adapter directory before writing through it", async () => {
    const stateDirectory = mkdtempSync(join(tmpdir(), "tend-program-adapters-"))
    const outsideDirectory = mkdtempSync(join(tmpdir(), "outside-program-adapters-"))
    symlinkSync(
      outsideDirectory,
      join(stateDirectory, "program-adapters-v1"),
      "dir",
    )

    await expect(
      materializeProgramAdapters({ stateDirectory }),
    ).rejects.toThrow("Tend's private program-adapter state is unsafe.")
    expect(readdirSync(outsideDirectory)).toEqual([])
  })

  test("refuses a linked adapter file without changing its target", async () => {
    const stateDirectory = mkdtempSync(join(tmpdir(), "tend-program-adapters-"))
    const materialized = await materializeProgramAdapters({ stateDirectory })
    const outsideFile = join(
      mkdtempSync(join(tmpdir(), "outside-program-adapter-")),
      "keep.txt",
    )
    writeFileSync(outsideFile, "outside stays\n")
    unlinkSync(materialized.piExtensionPath)
    symlinkSync(outsideFile, materialized.piExtensionPath)

    await expect(
      materializeProgramAdapters({ stateDirectory }),
    ).rejects.toThrow("Tend's private program-adapter state is unsafe.")
    expect(readFileSync(outsideFile, "utf8")).toBe("outside stays\n")
  })

  test("the Pi shim restores PATH, adds one explicit extension, and preserves process I/O and exit", async () => {
    const stateDirectory = mkdtempSync(join(tmpdir(), "tend-program-adapters-"))
    const downstreamDirectory = mkdtempSync(join(tmpdir(), "downstream-pi-"))
    const materialized = await materializeProgramAdapters({ stateDirectory })
    const downstreamPi = join(downstreamDirectory, "pi")
    writeFileSync(
      downstreamPi,
      `#!/bin/sh
printf 'path=<%s>\\n' "$PATH"
for argument do printf 'arg=<%s>\\n' "$argument"; done
IFS= read -r input
printf 'stdin=<%s>\\n' "$input"
printf 'stderr-marker\\n' >&2
exit 23
`,
    )
    chmodSync(downstreamPi, 0o700)
    const child = Bun.spawn(
      [join(materialized.binDirectory, "pi"), "--no-extensions", "work now"],
      {
        env: {
          PATH: `${materialized.binDirectory}:${downstreamDirectory}`,
          TEND_PI_PARENT_PATH: downstreamDirectory,
        },
        stdin: "pipe",
        stdout: "pipe",
        stderr: "pipe",
      },
    )
    child.stdin.write("from-stdin\n")
    child.stdin.end()
    const [exitCode, stdout, stderr] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ])

    expect(exitCode).toBe(23)
    expect(stdout).toBe(
      [
        `path=<${downstreamDirectory}>`,
        "arg=<--extension>",
        `arg=<${materialized.piExtensionPath}>`,
        "arg=<--skill>",
        `arg=<${materialized.boardSkillDirectory}>`,
        "arg=<--skill>",
        `arg=<${join(materialized.boardSkillDirectory, "../tend-pairing")}>`,
        "arg=<--no-extensions>",
        "arg=<work now>",
        "stdin=<from-stdin>",
        "",
      ].join("\n"),
    )
    expect(stderr).toBe("stderr-marker\n")
  })

  test("the Pi shim becomes the downstream process for signal delivery", async () => {
    const stateDirectory = mkdtempSync(join(tmpdir(), "tend-program-adapters-"))
    const downstreamDirectory = mkdtempSync(join(tmpdir(), "downstream-pi-"))
    const materialized = await materializeProgramAdapters({ stateDirectory })
    const pidFile = join(downstreamDirectory, "pid")
    const downstreamPi = join(downstreamDirectory, "pi")
    writeFileSync(
      downstreamPi,
      `#!/bin/sh
trap 'printf "%s\\n" signal-received; exit 42' TERM
printf '%s' "$$" > "$PID_FILE.pending"
/bin/mv "$PID_FILE.pending" "$PID_FILE"
while :; do /bin/sleep 1; done
`,
    )
    chmodSync(downstreamPi, 0o700)
    const child = Bun.spawn([join(materialized.binDirectory, "pi")], {
      env: {
        PATH: `${materialized.binDirectory}:${downstreamDirectory}`,
        TEND_PI_PARENT_PATH: downstreamDirectory,
        PID_FILE: pidFile,
      },
      stdout: "pipe",
      stderr: "pipe",
    })
    const deadline = Date.now() + 2_000
    while (!(await Bun.file(pidFile).exists()) && Date.now() < deadline) {
      await Bun.sleep(10)
    }
    expect(Number(readFileSync(pidFile, "utf8"))).toBe(child.pid)

    child.kill("SIGTERM")
    const [exitCode, stdout, stderr] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ])
    expect(exitCode).toBe(42)
    expect(stdout).toBe("signal-received\n")
    expect(stderr).toBe("")
  })

  test("embeds the exact tested Pi extension bytes", async () => {
    const file = new URL("./pi-extension.ts", import.meta.url)
    const source = readFileSync(file, "utf8")

    expect(INTERNAL_PROGRAM_ADAPTER_SOURCES.pi).toEqual({
      file: "apps/daemon/src/agents/pi-extension.ts",
      source,
    })
    expect(assertEmbeddedProgramAdapterSources()).toBe(
      INTERNAL_PROGRAM_ADAPTER_SOURCES,
    )
    expect(() =>
      new Bun.Transpiler({ loader: "ts" }).transformSync(source),
    ).not.toThrow()

    const directory = mkdtempSync(join(tmpdir(), "tend-pi-source-"))
    const copied = join(directory, "pi-extension.ts")
    writeFileSync(copied, source)
    const loaded = (await import(`${copied}?load=${crypto.randomUUID()}`)) as {
      default?: unknown
      createTendPiExtension?: unknown
    }
    expect(typeof loaded.default).toBe("function")
    expect(typeof loaded.createTendPiExtension).toBe("function")
  })

  test("survives compilation and is referenced by the daemon entry", async () => {
    const directory = mkdtempSync(join(tmpdir(), "tend-pi-compiled-"))
    const entry = join(directory, "read-adapter.ts")
    const executable = join(directory, "read-adapter")
    const accessor = new URL("./source.ts", import.meta.url).pathname
    writeFileSync(
      entry,
      [
        `import { assertEmbeddedProgramAdapterSources } from ${JSON.stringify(accessor)}`,
        `process.stdout.write(assertEmbeddedProgramAdapterSources().pi.source)`,
      ].join("\n"),
    )
    const built = await Bun.build({
      entrypoints: [entry],
      compile: { outfile: executable },
      minify: true,
    })
    expect(built.success).toBe(true)

    const child = Bun.spawn([executable], {
      cwd: directory,
      stdout: "pipe",
      stderr: "pipe",
    })
    const [exitCode, stdout, stderr] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ])
    expect(exitCode, stderr).toBe(0)
    expect(stdout).toBe(
      readFileSync(new URL("./pi-extension.ts", import.meta.url), "utf8"),
    )

    const daemonEntry = readFileSync(
      new URL("../bootstrap/daemon-sidecar.ts", import.meta.url),
      "utf8",
    )
    expect(daemonEntry).toContain("assertEmbeddedProgramAdapterSources()")
  })
})

describe("the tend-board skill", () => {
  test("is written beside the extension, named by the shim, and names the board's contract", async () => {
    const stateDirectory = mkdtempSync(join(tmpdir(), "tend-program-adapters-"))
    const materialized = await materializeProgramAdapters({ stateDirectory })
    expect(materialized.boardSkillDirectory).toBe(
      join(stateDirectory, "program-adapters-v1", "skills", "tend-board"),
    )
    const written = readFileSync(join(materialized.boardSkillDirectory, "SKILL.md"), "utf8")
    expect(written).toBe(TEND_BOARD_SKILL)
    expect(readFileSync(join(materialized.binDirectory, "pi"), "utf8")).toContain(
      '--skill "$adapter_directory/skills/tend-board"',
    )
    /* The contract an agent reads: both calls, the delta's header, the
       rule for the image, and the one key models get wrong. */
    expect(written.startsWith("---\nname: tend-board\ndescription: ")).toBe(true)
    for (const named of [
      "board.read",
      "board.patch",
      TEND_BOARD_DELTA_HEADER,
      '"as": "image"',
      "since",
      "`kind`, never `type`",
      "link",
      /* The diagramming contract: the rule, the mechanics Tend owns, and
         the field an agent uses to hand a route back. */
      "Text fits",
      "Arrows route themselves",
      'route: "auto"',
      'route: "hand"',
      /* The practices an agent writes to before it calls anything, always on,
         and the tool catalogue it chooses from — no route is prescribed. */
      "flowchart TD",
      "the node list and the edge list",
      "One diagram answers one question",
      "at most 5 words / 40",
      "A sentence is not a label",
      "Every node sits on an edge",
      "bind to shape ids, never to points",
      "Place beside, never on top",
      "a colour or one more node",
      "The tools, and what each is good at",
      "boardFlowchartSource",
      "boardFlowchartRevise",
      "pick what suits the drawing",
      "The same content written twice",
      /* The person's comments: the message they arrive as, and the three
         calls an agent answers them with — by id. */
      TEND_BOARD_COMMENTS_HEADER,
      "board.comments.reply",
      "board.comments.resolve",
      "board.comments.list",
      '"comment": "<comment id>"',
      "never see one the person has not sent",
    ]) {
      expect(written).toContain(named)
    }
    /* The image is the last check, not the first, and it is one line. */
    expect(written).toMatch(/Look once at the image/)
    expect(written).toMatch(/Look at it only at key moments/)
    expect(written).toMatch(/when the user asks you in plain words/)
    expect(written).not.toContain("Diagram, don't write")
    const pairing = readFileSync(join(materialized.boardSkillDirectory, "../tend-pairing/SKILL.md"), "utf8")
    expect(pairing).toBe(TEND_PAIRING_SKILL)
    expect(pairing).toContain("Diagram, don't write")
    expect(pairing).toContain("One idea per box")
    /* The pairing skill points at the numbers; it does not restate them. */
    expect(pairing).toContain("the `tend-board` skill")
    /* No skill ranks the ways to draw or caps a diagram by node count. */
    for (const source of [written, pairing]) {
      expect(source).not.toMatch(/\b(first|second) way\b/)
      expect(source).not.toMatch(/at most 12 nodes/i)
      /* A drawing that came from source can be changed through source too. */
      expect(source).not.toContain("the only way to change a drawing")
    }
    expect(pairing).not.toContain("40 characters")
  })
})

import { expect, test } from "bun:test"
import { join } from "node:path"
import { Effect } from "effect"
import { makeContextEnvironment } from "../../../src/context"
import { loadContextBuilderAdapter } from "../../../src/context-builder"

/**
 * This directory is copied into `~/.config/tend/profiles/` verbatim, so the
 * only claim worth testing is that Tend's own loader finds it there and gets an
 * adapter back. `examples/profiles` stands in for the installed profiles
 * directory, which is why the conventional layout has to match to the byte: a
 * test that imported the entry module directly would pass while the daemon
 * looked somewhere else.
 */
test("the example builder profile loads through Tend's own loader and launches pi", async () => {
  const stateRoot = "/Users/example/.config/tend/state"
  const adapter = await Effect.runPromise(
    loadContextBuilderAdapter({
      environment: makeContextEnvironment(stateRoot),
      profilesDirectory: join(import.meta.dir, ".."),
    }),
  )

  const launch = adapter.launch({ initialPrompt: "Interview me" })

  expect(launch.executable).toBe("/usr/bin/env")
  expect(launch.args).toContain("pi")
  expect(launch.args).toContain("Interview me")
  // The conversation is kept under Tend's state root, told rather than guessed.
  expect(launch.args).toContain(
    join(stateRoot, "context-builder", "sessions", "id-context-builder"),
  )
})

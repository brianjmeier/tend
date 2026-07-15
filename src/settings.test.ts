import { expect, test } from "bun:test"
import { Effect } from "effect"
import { decodeTendSettings } from "./index"

test("settings accept exactly one absolute contexts directory and repository path", async () => {
  await expect(
    Effect.runPromise(
      decodeTendSettings({
        contextsDirectory: "/Users/example/.config/tend/contexts",
        repositoryPath: "/Users/example/dev/project",
      }),
    ),
  ).resolves.toEqual({
    contextsDirectory: "/Users/example/.config/tend/contexts",
    repositoryPath: "/Users/example/dev/project",
  })

  for (const input of [
    {
      contextsDirectory: "relative/contexts",
      repositoryPath: "/Users/example/dev/project",
    },
    {
      contextsDirectory: "/Users/example/.config/tend/contexts",
      repositoryPath: "relative/project",
    },
    {
      contextsDirectory: "/Users/example/.config/tend/contexts",
      repositoryPath: "/Users/example/dev/project",
      worktreesDirectory: "/Users/example/dev/worktrees",
    },
  ]) {
    const decoded = await Effect.runPromise(
      decodeTendSettings(input).pipe(Effect.either),
    )
    expect(decoded._tag).toBe("Left")
  }
})

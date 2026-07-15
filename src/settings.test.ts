import { expect, test } from "bun:test"
import { Effect } from "effect"
import { decodeTendSettings } from "./index"

test("settings accept one appearance and exactly two absolute configured paths", async () => {
  await expect(
    Effect.runPromise(
      decodeTendSettings({
        appearance: "dark",
        contextsDirectory: "/Users/example/.config/tend/contexts",
        repositoryPath: "/Users/example/dev/project",
      }),
    ),
  ).resolves.toEqual({
    appearance: "dark",
    contextsDirectory: "/Users/example/.config/tend/contexts",
    repositoryPath: "/Users/example/dev/project",
  })

  for (const input of [
    {
      appearance: "dark",
      contextsDirectory: "relative/contexts",
      repositoryPath: "/Users/example/dev/project",
    },
    {
      appearance: "dark",
      contextsDirectory: "/Users/example/.config/tend/contexts",
      repositoryPath: "relative/project",
    },
    {
      appearance: "sepia",
      contextsDirectory: "/Users/example/.config/tend/contexts",
      repositoryPath: "/Users/example/dev/project",
    },
    {
      appearance: "light",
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

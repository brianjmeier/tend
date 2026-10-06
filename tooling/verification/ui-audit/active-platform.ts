import { join } from "node:path"

export async function activePlatformFixture(scratch: string): Promise<string | undefined> {
  const file = Bun.file(join(scratch, ".ui-audit-next-phase.json"))
  if (!await file.exists()) return undefined
  const profile: unknown = await file.json()
  if (profile && typeof profile === "object" && "platformFixture" in profile && typeof profile.platformFixture === "string") return profile.platformFixture
  throw new Error("The owned QA phase profile is invalid.")
}

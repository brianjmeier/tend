/** A scenario file's shape, held before it is played: one default export
 *  with a name (the file's), a line about it, the profiles it plays on and
 *  its `run`. README.md under board-scenarios/ says the same in prose. */
import { PROFILES, type ProfileName } from "./args"
import type { Scenario } from "./proof"

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null

export const scenarioOf = (fileName: string, loaded: unknown): Scenario | { readonly error: string } => {
  const exported = isRecord(loaded) && "default" in loaded ? loaded.default : loaded
  if (!isRecord(exported)) return { error: `${fileName}: the default export is not a scenario object` }
  const { name, about, profiles, run } = exported
  if (name !== fileName) return { error: `${fileName}: its name reads ${JSON.stringify(name)}; a scenario is named after its file` }
  if (typeof about !== "string" || about.trim() === "") return { error: `${fileName}: \`about\` says nothing` }
  if (!Array.isArray(profiles) || profiles.length === 0) return { error: `${fileName}: \`profiles\` lists none` }
  const known = new Set<string>(PROFILES.map((profile) => profile.name))
  for (const profile of profiles) {
    if (typeof profile !== "string" || !known.has(profile)) return { error: `${fileName}: no profile named ${JSON.stringify(profile)}; the profiles are ${[...known].join(", ")}` }
  }
  if (typeof run !== "function") return { error: `${fileName}: \`run\` is not a function` }
  return { name, about, profiles: profiles as ProfileName[], run: run as Scenario["run"] }
}

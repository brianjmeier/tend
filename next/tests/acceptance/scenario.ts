import { Daemons, type Harness } from "./harness"
import { waitsOn, type ModuleId } from "./modules"

export type Scenario = {
  readonly name: string
  readonly proves: string
  readonly needs: readonly ModuleId[]
  readonly daemons: "one" | "two"
  run(daemons: Daemons): Promise<void>
}

export type Arming = { readonly kind: "waits"; readonly on: string } | { readonly kind: "armed"; readonly run: () => Promise<void> }

const waitWords = (missing: readonly ModuleId[], harness: Harness | null): string => {
  const named = harness === null ? [...missing, "the harness"] : missing
  return named.join(", ")
}

export const arm = (scenario: Scenario, harness: Harness | null, wired: readonly ModuleId[]): Arming => {
  const missing = waitsOn(scenario.needs, wired)
  if (harness === null || missing.length > 0) return { kind: "waits", on: waitWords(missing, harness) }
  return {
    kind: "armed",
    run: async () => {
      const daemons = await Daemons[scenario.daemons](harness)
      try {
        await scenario.run(daemons)
      } finally {
        await daemons.stop()
      }
    },
  }
}

export const titleOf = (scenario: Scenario, arming: Arming): string =>
  arming.kind === "waits" ? `${scenario.name} waits on ${arming.on}` : `${scenario.name}: ${scenario.proves}`

import type { AgentProgram } from "tend"
import { piSessionFileOf, piTransport } from "tend/agents"

export type Lane = {
  goal: string; scenario: Scenario; model?: string
  workspace?: { mode: "isolated" | "shared"; branch?: string }
}
export type Scenario = { tag: string } & (
  | { kind: "idle" | "once" | "reporter" | "mailer" | "refuse" }
  | { kind: "asker"; question: string; options: readonly string[] }
  | { kind: "inspector"; inspect?: { root?: string; sessionId?: string } }
  | { kind: "coordinator"; lanes: Lane[]; brief?: boolean; synthesize?: boolean; rest?: boolean }
)
export type ScenarioConfiguration = { scenario: Scenario; goal: string; supervisor: string | null; home: string }

export const scenarioProgram = (runtimeExecutable: string, runnerPath: string, home: string): AgentProgram => ({
  id: "lifecycle-scenario",
  effort: { kind: "none" },
  command: ({ stateDir, resume }) => ({ executable: runtimeExecutable, args: [runnerPath, "--session", piSessionFileOf(stateDir, resume), "--home", home] }),
  transport: piTransport(),
})
export const scenarioEnvironment = (home: string) => (
  scenario: Scenario, goal: string, supervisor: string | null,
): Record<string, string> => ({
  TEND_LIFECYCLE_SCENARIO: JSON.stringify({ scenario, goal, supervisor, home } satisfies ScenarioConfiguration),
})

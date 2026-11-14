export const MODULES = {
  contracts: ["wire", "world", "sdk", "program-ports", "machine-ports", "view-contract", "acceptance"],
  state: ["state", "diagnostics", "boot", "handover"],
  runtime: ["runtime", "registry", "loader", "admission", "gate"],
  sessions: ["sessions", "worktrees", "code-tendies", "files"],
  conversations: ["turns", "monitors", "mail", "asks"],
  programs: ["pi", "claude-code", "codex", "opencode", "models"],
  link: ["serve", "helper", "link", "machines", "phone-gateway"],
  gardens: ["gardens", "boards", "settings", "templates", "comments", "workflows"],
  app: ["tokens", "view-model", "catalogue", "board", "face", "shell", "regions", "asks", "transcript", "composer", "palette", "settings"],
  tools: ["github", "pr", "tickets", "databases", "tunnels", "push", "safety-rules", "verdicts", "messages", "board", "session"],
  roles: ["builder", "fixer", "reviewer", "plan", "spec-writer", "pantry", "tunnels", "safety-gate", "safety-reviewer", "upkeep", "home"],
} as const

export type Cluster = keyof typeof MODULES

export type ModuleId = { [C in Cluster]: `${C}/${(typeof MODULES)[C][number]}` }[Cluster]

export const everyModule = (): ModuleId[] =>
  (Object.keys(MODULES) as Cluster[]).flatMap((cluster) => MODULES[cluster].map((name) => `${cluster}/${name}` as ModuleId))

export const waitsOn = (needs: readonly ModuleId[], wired: readonly ModuleId[]): ModuleId[] => needs.filter((module) => !wired.includes(module))

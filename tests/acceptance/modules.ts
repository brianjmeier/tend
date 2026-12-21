export const MODULES = {
  contracts: [
    "wire",
    "world",
    "sdk",
    "program-ports",
    "machine-ports",
    "view-contract",
    "acceptance",
  ],
  state: ["state", "diagnostics", "boot", "handover"],
  runtime: [
    "runtime",
    "registry",
    "loader",
    "admission",
    "gate",
    "listeners",
    "isolate",
  ],
  tendies: ["tendies", "runs", "worktrees", "files"],
  conversations: ["turns", "mail", "asks"],
  programs: ["pi", "claude-code", "opencode", "antigravity", "models"],
  link: ["serve", "helper", "link", "machines", "phone-gateway"],
  gardens: ["gardens", "boards", "settings", "comments", "workflows"],
  app: [
    "tokens",
    "view-model",
    "catalogue",
    "board",
    "face",
    "shell",
    "regions",
    "asks",
    "transcript",
    "composer",
    "palette",
    "settings",
  ],
  toolkits: [
    "github",
    "pr",
    "tickets",
    "databases",
    "tunnels",
    "branch",
    "safety-rules",
    "messages",
    "board",
    "tendy",
  ],
  roles: [
    "builder",
    "fixer",
    "reviewer",
    "plan",
    "spec-writer",
    "safety-reviewer",
    "gardener",
  ],
} as const;

export type Cluster = keyof typeof MODULES;

export type ModuleId = {
  [C in Cluster]: `${C}/${(typeof MODULES)[C][number]}`;
}[Cluster];

export const everyModule = (): ModuleId[] =>
  (Object.keys(MODULES) as Cluster[]).flatMap((cluster) =>
    MODULES[cluster].map((name) => `${cluster}/${name}` as ModuleId),
  );

export const waitsOn = (
  needs: readonly ModuleId[],
  wired: readonly ModuleId[],
): ModuleId[] => needs.filter((module) => !wired.includes(module));

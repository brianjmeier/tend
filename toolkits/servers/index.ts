import { resourcePools, refusesNothing, text } from "tend";
const SERVER_COMMAND = "servers.command";
const SERVER_READY_PATH = "servers.readyPath";
const SERVER_MEMORY = "servers.maxMemoryMb";
const pool = resourcePools.clientPool({
  singular: "server",
  variants: ["dev"],
  limit: 4,
  slots: 32,
  buildsWithin: 15 * 60_000,
  idleMs: 1800000,
  requiresWorkspace: true,
  id: "servers",
  name: "Servers",
  needs:
    "Carried by a role that runs a local dev server in its worktree; configure servers.command and check that Automations are on in the garden.",
  settings: [
    {
      shownOn: "agent",
      job: "machines",
      id: SERVER_COMMAND,
      label:
        "Command to start each dev server (PORT env var and {{port}} / {{workdir}} placeholders are available)",
      default: "",
      control: { kind: "text", trims: true },
      refuses: refusesNothing,
      critical: {
        why: "it names the command run to start each dev server",
        runs: "reviewed",
      },
    },
    {
      shownOn: "agent",
      job: "machines",
      id: SERVER_READY_PATH,
      label: "HTTP path polled on 127.0.0.1:<port> to detect readiness",
      default: "/",
      control: { kind: "text", trims: true },
      refuses: refusesNothing,
      critical: null,
    },
    {
      shownOn: "agent",
      job: "machines",
      id: SERVER_MEMORY,
      label:
        "Maximum memory (MB) per leased dev server before Tend stops it to protect this machine",
      default: 2048,
      control: { kind: "count", least: 256, most: 65536 },
      refuses: refusesNothing,
      critical: null,
    },
  ],
  input: {
    name: { type: "string" },
  },
  says: "Asks Tend for a managed dev server running in your worktree on an isolated port. It answers at once with the lease as it stands, starts the server in the background, and mails you its URL when ready. Never start long-running dev servers on fixed ports directly in bash: lease one here and give it back with servers.release when done.",

  variant: () => "dev",
  label: (input) => input.name || "dev",
  memorySetting: SERVER_MEMORY,
  commands: [
    {
      setting: SERVER_COMMAND,
      launched: "command",
      line: String,
      cwd: "workspace",
      remakes: true,
    },
  ],
  settingsFor: (tend) => ({
    command: resourcePools.settingOf(tend, SERVER_COMMAND, text),
    readyPath: resourcePools.settingOf(tend, SERVER_READY_PATH, text),
  }),
  ready: (one) => ({
    kind: "ready",
    spec: { name: one.label ?? "dev" },
    connect: {
      name: one.label ?? "dev",
      port: one.port,
      url: one.outputs!.URL!,
    },
  }),
});
export const guests = pool.guests;
export default pool.toolkit;

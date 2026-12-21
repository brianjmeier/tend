import { defineLeasePool, refusesNothing } from "tend";

import {
  SERVER_COMMAND,
  SERVER_MEMORY,
  SERVER_READY_PATH,
  serverDriver,
} from "./process";

export default defineLeasePool({
  id: "servers",
  name: "Servers",
  needs:
    "Carried by a role that runs a local dev server in its worktree; configure servers.command and turn Automations on in the garden.",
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
      critical: { why: "it names the command run to start each dev server" },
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
  leaseInput: {
    name: { type: "string" },
  },
  leaseSays:
    "Asks Tend for a managed dev server running in your worktree on an isolated port. It answers at once with the lease as it stands, starts the server in the background, and mails you its URL when ready. Never start long-running dev servers on fixed ports directly in bash: lease one here and give it back with servers.release when done.",
  specOf: (input) => ({ name: input.name || "dev" }),
  driver: serverDriver,
});

import { resourcePools, refusesNothing, shellLine, text } from "tend";
const BROWSER_CLI = "browsers.cli";
const BROWSER_MEMORY = "browsers.maxMemoryMb";
const BROWSER_NEEDS = ["headless", "headed"] as const;
const pool = resourcePools.clientPool({
  singular: "browser",
  variants: BROWSER_NEEDS,
  limit: 4,
  slots: 32,
  buildsWithin: 5 * 60_000,
  idleMs: 900000,
  id: "browsers",
  name: "Browsers",
  needs:
    "Carried by any role that drives a browser (Playwright, agent-browser, screenshots, demos); starts nothing until Automations is on in the garden.",
  settings: [
    {
      shownOn: "agent",
      job: "machines",
      id: BROWSER_CLI,
      label: "Chrome or Chromium binary path (leave empty to auto-detect)",
      default: "",
      control: { kind: "text", trims: true },
      refuses: refusesNothing,
      critical: {
        why: "it names the browser binary launched for each lease",
        runs: "reviewed",
      },
    },
    {
      shownOn: "agent",
      job: "machines",
      id: BROWSER_MEMORY,
      label:
        "Maximum memory (MB) per leased browser before Tend stops it to protect this machine",
      default: 2048,
      control: { kind: "count", least: 256, most: 65536 },
      refuses: refusesNothing,
      critical: null,
    },
  ],
  input: {
    needs: { type: "string", enum: BROWSER_NEEDS },
  },
  says: "Asks Tend for a managed Chrome/Chromium browser on this machine (headless or headed). It answers at once with the lease as it stands, starts the browser in the background, and mails you its CDP URL and WebSocket endpoint when ready. Never launch Chrome, Chromium, or a new Playwright browser binary directly: always lease one here, connect via chromium.connectOverCDP(cdpUrl), and give it back with browsers.release when done. While you hold one, asking for the other kind is refused: give yours back first. Idle browsers are automatically released after the idle limit, and any browser exceeding its memory cap is stopped automatically.",

  variant: (input) => input.needs,
  memorySetting: BROWSER_MEMORY,
  commands: [
    {
      setting: BROWSER_CLI,
      launched: "executable",
      line: (value) => shellLine([String(value)]),
      adds: "the switches that open a browser with its own profile and port",
      cwd: null,
    },
  ],
  settingsFor: (tend) => ({
    executable: resourcePools.settingOf(tend, BROWSER_CLI, text),
  }),
  ready: (one) => ({
    kind: "ready",
    spec: { needs: one.variant },
    connect: {
      needs: one.variant,
      port: one.port,
      cdpUrl: one.outputs!.CDP_URL!,
      wsEndpoint: one.outputs!.CDP_WS_ENDPOINT!,
      profileDir: one.profileDir ?? "",
    },
  }),
});
export const guests = pool.guests;
export default pool.toolkit;

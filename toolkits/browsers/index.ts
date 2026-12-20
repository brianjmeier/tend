import { leasehold, refusesNothing } from "tend";

import {
  BROWSER_CLI,
  BROWSER_MEMORY,
  BROWSER_NEEDS,
  browserDriver,
  type BrowserNeeds,
} from "./chrome";

const pool = leasehold.hostedLeasePool(
  {
    id: "browsers",
    name: "Browsers",
    needs:
      "Carried by any role that drives a browser (Playwright, agent-browser, screenshots, demos); starts nothing until Automations is on in the garden.",
    settings: [
      {
        shownOn: "agent",
        id: BROWSER_CLI,
        label: "Chrome or Chromium binary path (leave empty to auto-detect)",
        default: "",
        control: { kind: "text", trims: true },
        refuses: refusesNothing,
        critical: {
          why: "it names the browser binary launched for each lease",
        },
      },
      {
        shownOn: "agent",
        id: BROWSER_MEMORY,
        label:
          "Maximum memory (MB) per leased browser before Tend stops it to protect this machine",
        default: leasehold.chrome.CHROME.maxMemoryMb,
        control: { kind: "count", least: 256, most: 65536 },
        refuses: refusesNothing,
        critical: null,
      },
    ],
    leaseInput: {
      needs: { type: "string", enum: BROWSER_NEEDS },
    },
    leaseSays:
      "Asks Tend for a managed Chrome/Chromium browser on this machine (headless or headed). It answers at once with the lease as it stands, starts the browser in the background, and mails you its CDP URL and WebSocket endpoint when ready. Never launch Chrome, Chromium, or a new Playwright browser binary directly: always lease one here, connect via chromium.connectOverCDP(cdpUrl), and give it back with browsers.release when done. Idle browsers are automatically released after the idle limit, and any browser exceeding its memory cap is stopped automatically.",
    specOf: (input) => ({ needs: input.needs as BrowserNeeds }),
    driver: browserDriver,
  },
  BROWSER_NEEDS,
  (needs) => ({ needs: needs as BrowserNeeds }),
  (spec) => spec.needs,
);
export const guests = pool.guests;
export default pool.toolkit;

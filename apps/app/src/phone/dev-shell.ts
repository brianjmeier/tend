import { isRecord } from "../../../../packages/protocol/src/decode";
import { readPairingLink } from "../../../../packages/protocol/src/phone";
import { PHONE_SURFACE, type Nearby } from "./surface";
import type { Shell } from "../shell-bridge";
import type { Outside } from "../transcript/words-context";
import { PHONE_SHELL } from "./start";

export const DEV_PHONE_QUERY = "phone";

export const DEV_NEARBY_QUERY = "nearby";

export const DEV_NEAR_QUERY = "near";

const DEV_COMPUTERS: Nearby = {
  kind: "searching",
  computers: [
    {
      name: "Studio desk",
      relay: "http://127.0.0.1:8787",
      route: "abcdefghijklmnopqrstuvwxyz",
      seal: "abcdefghijklmnopqrstuvwxyz234567",
      code: true,
    },
    {
      name: "Kitchen laptop",
      relay: "https://relay.example",
      route: "zyxwvutsrqponmlkjihgfedcba",
      seal: "765432zyxwvutsrqponmlkjihgfedcba",
      code: false,
    },
  ],
};

const devNearby = (asked: string | null, near: string | null): Nearby => {
  const link = near === null ? null : readPairingLink(near);
  if (link !== null)
    return {
      kind: "searching",
      computers: [
        {
          name: "This computer",
          relay: link.relay,
          route: link.route,
          seal: link.seal,
          code: true,
        },
      ],
    };
  if (asked === "none") return { kind: "searching", computers: [] };
  if (asked === "denied") return { kind: "denied" };
  return DEV_COMPUTERS;
};

export const devPhoneShell = (
  search: string,
  devServer: boolean,
  open: Outside["open"],
): Shell | null => {
  const asked = new URLSearchParams(search);
  if (!devServer || !asked.has(DEV_PHONE_QUERY)) return null;
  let link = asked.get("link");
  const nearby = devNearby(
    asked.get(DEV_NEARBY_QUERY),
    asked.get(DEV_NEAR_QUERY),
  );
  return {
    invoke: async (command, args) => {
      if (command === PHONE_SURFACE && isRecord(args.request)) {
        const { kind, href } = args.request;
        if (kind === "nearby") return nearby;
        if (kind === "clear" || kind === "stopNearby") return {};
        if (kind === "open" && typeof href === "string") {
          open(href);
          return {};
        }
      }
      if (command === "shell_kind") return PHONE_SHELL;
      if (command !== "opened_link")
        throw new Error(`${command} is not allowed in the phone app`);
      const taken = link;
      link = null;
      return taken;
    },
    lines: () => ({ id: 0, channel: null }),
  };
};

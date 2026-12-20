import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

import {
  ROUTE_FRAME_BOUND,
  ROUTE_PIPES_PER_ROUTE,
  ROUTE_UNADMITTED_PIPES,
  type RouteControl,
} from "../../../packages/protocol/src/relay";
import {
  SEAL_FINISH_BYTES,
  SEAL_HELLO_BYTES,
  SEAL_STEP_ABOVE,
  SEAL_STEPS,
  SEAL_TAG_BYTES,
  SEAL_WELCOME_BYTES,
} from "../../../packages/protocol/src/seal";
import { realWorld } from "../../../packages/world/src/real";
import {
  PAIR_HELD,
  phoneView,
  RELAY_ELSEWHERE,
  RELAY_HTTPS,
  relayHereOf,
  relayHereView,
  RELAY_SHOWN,
  relayInstructions,
  relayOnlyHereOf,
} from "../../../packages/view/src/phone";
import { RELAY_MAIN } from "../../pack/src/relay";
import {
  localRelayOf,
  RELAY_HERE_PORT,
} from "../../daemon/src/phone/relay-here";
import type {
  PhoneLine,
  PhoneShown,
} from "../../../packages/protocol/src/phone";
import { LINK_LADDER_MS, LINK_PING_MS } from "../../daemon/src/phone/link";
import { TOLD } from "../../daemon/src/phone/told";
import { startRelay } from "./program";
import worker from "./worker";

const REPOSITORY = resolve(import.meta.dir, "../../..");
const README = resolve(import.meta.dir, "../README.md");

const readme = async (): Promise<string> =>
  (await Bun.file(README).text()).replace(/\s+/g, " ");

const CONTROLS = [
  "challenge",
  "claim",
  "hello",
  "ping",
  "pong",
  "pipe-open",
  "pipe-close",
  "pipe-ack",
  "pipe-admitted",
  "refused",
] as const;
type Every<Listed, All> = [All] extends [Listed]
  ? true
  : "a route control is missing from the list the README is held to";
true satisfies Every<(typeof CONTROLS)[number], RouteControl["t"]>;

type Wrangler = {
  readonly name: string;
  readonly main: string;
  readonly durable_objects: {
    readonly bindings: readonly {
      readonly name: string;
      readonly class_name: string;
    }[];
  };
  readonly migrations: readonly {
    readonly tag: string;
    readonly new_sqlite_classes: readonly string[];
  }[];
};

const sectionOf = (text: string, heading: string): string => {
  const from = text.indexOf(`## ${heading}`);
  const to = text.indexOf(" ## ", from + 3);
  return text.slice(from, to === -1 ? undefined : to);
};

test("every file the README names is in the repository", async () => {
  const named = [
    ...new Set(
      [
        ...(await readme()).matchAll(/`((?:apps|packages|native)\/[^`<>]+)`/g),
      ].map((match) => match[1] ?? ""),
    ),
  ];
  const missing = named.filter(
    (path) => !existsSync(resolve(REPOSITORY, path)),
  );
  expect([named.length > 8, missing]).toEqual([true, []]);
});

test("what the README says a relay sees names every control a relay carries, and its numbers are the code's", async () => {
  const sees = sectionOf(await readme(), "What a relay can see");
  const flat = sees.replace(/\s+/g, " ");
  expect([
    CONTROLS.filter((control) => !sees.includes(`\`${control}\``)),
    sees.includes("an `ack` from the phone"),
    sees.includes(`a \`ping\` every ${LINK_PING_MS / 1000} seconds`),
    [SEAL_HELLO_BYTES, SEAL_WELCOME_BYTES, SEAL_FINISH_BYTES].every((bytes) =>
      sees.includes(`${bytes} bytes`),
    ) && sees.includes(`plus ${SEAL_TAG_BYTES} bytes`),
    flat.includes(
      `${SEAL_STEPS[0]} bytes, ${SEAL_STEPS[1] / 1024} KiB, ${SEAL_STEPS[2] / 1024} KiB, and above that the next multiple of ${SEAL_STEP_ABOVE / 1024} KiB`,
    ),
    flat.includes(`Anything under ${SEAL_STEPS[0]} bytes is one size`) &&
      flat.includes(`${SEAL_STEPS[0] + SEAL_TAG_BYTES} bytes`),
  ]).toEqual([[], true, true, true, true, true]);
});

test("the words the README quotes as a daemon's are on the daemon's closed list, the relay's are the relay's, and the tests it names are there by those names", async () => {
  const text = await readme();
  const said = await Promise.all(
    [
      "apps/relay/src/core.ts",
      "apps/daemon/src/phone/sealed-line.test.ts",
      "packages/protocol/src/seal.test.ts",
      "packages/protocol/src/phone.test.ts",
    ].map((path) => Bun.file(resolve(REPOSITORY, path)).text()),
  );
  const quoted = [
    ...sectionOf(text, "What a relay can see").matchAll(/"([^"]+)"/g),
  ].map((match) => match[1] ?? "");
  const told: readonly string[] = Object.values(TOLD);
  expect([
    quoted.filter(
      (words) =>
        !told.includes(words) &&
        !said.some((source) => source.includes(`"${words}"`)),
    ),
    quoted.length > 5,
  ]).toEqual([[], true]);
});

test("the README's bounds are the code's", async () => {
  const text = await readme();
  const seconds = LINK_LADDER_MS.map((ms) => ms / 1000);
  expect([
    text.includes(
      `at most ${ROUTE_PIPES_PER_ROUTE} lines, ${ROUTE_UNADMITTED_PIPES} of them from phones that have not proved themselves`,
    ),
    text.includes(`a frame is at most ${ROUTE_FRAME_BOUND / 1024 / 1024} MiB`),
    text.includes(
      `after ${seconds.slice(0, -2).join(", ")} and ${seconds.at(-2)} seconds and then every ${seconds.at(-1)}`,
    ),
  ]).toEqual([true, true, true]);
});

test("the settings' words the README quotes are the ones Tend shows", async () => {
  const text = await readme();
  const shown = (line: PhoneLine, paired: number): string => {
    const devices = Array.from({ length: paired }, (_, at) => ({
      id: `d-${at}`,
      name: "a phone",
      paired: "2026-11-24T09:00:00.000Z",
      seen: "2026-11-24T09:00:00.000Z",
    }));
    return phoneView(
      {
        kind: "read",
        shown: {
          on: true,
          relay: "https://relay.example.com",
          line,
          devices,
          pairing: null,
          ended: null,
          ask: null,
          relayHere: { kind: "off" },
        },
      },
      Date.parse("2026-11-24T09:00:00.000Z"),
    ).words;
  };
  const words = [
    shown({ kind: "up" }, 0),
    shown({ kind: "up" }, 1),
    shown({ kind: "refused", why: "…" }, 0),
    shown({ kind: "unusable-relay", why: "…" }, 0),
    shown({ kind: "dialling", attempt: 1, why: null }, 0),
    shown({ kind: "dialling", attempt: 1, why: "…" }, 0),
  ];
  expect(words.filter((said) => !text.includes(`"${said}"`))).toEqual([]);
});

test("each host answers its health as the README says", async () => {
  const text = await readme();
  const world = realWorld();
  const relay = startRelay({
    hostname: "127.0.0.1",
    port: 0,
    clock: world.clock,
    random: world.random,
    crypto: world.crypto,
    publicUrl: null,
    report: () => {},
  });
  const program = await Promise.all(
    ["/", "/health"].map(async (path) =>
      JSON.stringify(await (await fetch(`${relay.url}${path}`)).json()),
    ),
  );
  await relay.stop();
  const env: Parameters<typeof worker.fetch>[1] = {
    ROUTES: {
      get: () => {
        throw new Error("health reaches no route");
      },
      idFromName: () => {
        throw new Error("health reaches no route");
      },
    },
  };
  const cloudflare = await Promise.all(
    ["/", "/health"].map(async (path) =>
      JSON.stringify(
        await (
          await worker.fetch(new Request(`https://relay.test${path}`), env)
        ).json(),
      ),
    ),
  );
  expect([
    program,
    cloudflare,
    text.includes('`{"relay":"tend","routes":1}`'),
    text.includes('`{"relay":"tend"}`'),
  ]).toEqual([
    ['{"relay":"tend","routes":0}', '{"relay":"tend","routes":0}'],
    ['{"relay":"tend"}', '{"relay":"tend"}'],
    true,
    true,
  ]);
});

test("what the phone's settings say is here: no relay run for you unless you turn one on, https only, and the two ways to put it in front", async () => {
  const own = sectionOf(await readme(), "Run your own");
  const https = own.slice(own.indexOf("### Put https in front"));
  const quoted = [
    "Tend runs no relay for you",
    RELAY_HTTPS.slice(0, RELAY_HTTPS.indexOf(":")),
  ];
  expect([
    quoted.filter((said) => !own.includes(said)),
    ["Tailscale", "Caddy"].filter(
      (way) => !RELAY_HTTPS.includes(way) || !https.includes(way),
    ),
  ]).toEqual([[], []]);
});

test("a computer of your own leads with the switch Tend shows and the words under it, then keeps the line from a copy of the repository, which runs the same main file", async () => {
  const own =
    (await readme())
      .split("### A computer of your own")[1]
      ?.split("### Put https in front")[0] ?? "";
  const local = localRelayOf(RELAY_HERE_PORT);
  const here = (relayHere: PhoneShown["relayHere"]): string =>
    relayHereView(relayHere).words ?? "";
  const stopped = here({ kind: "stopped", why: "…" });
  const switched = `**${relayHereOf("<computer>").replace(" <computer>", "")}`;
  const scripts = (
    (await Bun.file(resolve(REPOSITORY, "package.json")).json()) as {
      readonly scripts: Readonly<Record<string, string>>;
    }
  ).scripts;
  const fromRepository = `bun run relay --port ${RELAY_HERE_PORT}`;
  expect([
    own.indexOf(switched) >= 0 &&
      own.indexOf(switched) < own.indexOf(fromRepository),
    [
      here({ kind: "starting" }),
      here({ kind: "listening", url: local }),
      stopped.slice(0, stopped.indexOf("…") + 1),
      relayOnlyHereOf("<computer>"),
      PAIR_HELD,
    ].filter((said) => !own.includes(`"${said}"`)),
    own.includes(`port ${RELAY_HERE_PORT}`),
    scripts.relay,
  ]).toEqual([true, [], true, `bun ${RELAY_MAIN}`]);
});

test("the Cloudflare guide names the Worker, its binding, its Durable Object class and its migration as wrangler.toml declares them", async () => {
  const guide = sectionOf(
    (await readme()).replace(/ ### /g, " ## "),
    "Cloudflare",
  );
  const wrangler = Bun.TOML.parse(
    await Bun.file(resolve(import.meta.dir, "../wrangler.toml")).text(),
  ) as Wrangler;
  const [binding] = wrangler.durable_objects.bindings;
  const [migration] = wrangler.migrations;
  const named = [
    wrangler.name,
    wrangler.main,
    binding!.name,
    binding!.class_name,
    migration!.tag,
    `https://${wrangler.name}.<your-subdomain>.workers.dev`,
  ];
  expect([
    named.filter((word) => !guide.includes(`\`${word}\``)),
    migration!.new_sqlite_classes,
    guide.includes(relayHereOf("<computer>")),
  ]).toEqual([[], [binding!.class_name], true]);
});

test("the instructions the app shows are this file's: each section it names is here and says something, and the routes it leaves out are here under the names it gives", async () => {
  const text = await Bun.file(README).text();
  const shown = relayInstructions(text);
  const said = RELAY_SHOWN.map(
    (heading) =>
      shown.split(`## ${heading}\n`)[1]?.split("\n## ")[0]?.trim().length ?? 0,
  );
  const named = [...RELAY_ELSEWHERE.matchAll(/"([^"]+)"/g)].map(
    (match) => match[1] ?? "",
  );
  expect([
    said.filter((length) => length < 200),
    named.filter((heading) => !text.includes(`### ${heading}\n`)),
    named.length,
    shown.includes("bun run relay"),
  ]).toEqual([[], [], 2, false]);
});

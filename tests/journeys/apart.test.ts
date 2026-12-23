import { expect, test } from "bun:test";
import { relative } from "node:path";

import { devOf, leadsTo } from "../../apps/app/dev";
import { SDK_SOURCES } from "../../apps/pack/src/index";
import {
  installForCheckout,
  installForHome,
  launchAgentOf,
} from "../../packages/world/src/install";
import { answersAsTend, CHECKOUT, strangerEnv } from "./real";

const HOME = "/home/fern";

test("a Tend in development shares no data, socket, port or label with the installed one, or with another checkout", () => {
  for (const system of ["macos", "other"] as const) {
    const places = [
      installForHome(HOME, system),
      installForCheckout(HOME, "/code/tend", system),
      installForCheckout(HOME, "/code/tend-two", system),
    ].map((placed) => {
      if (placed.kind === "refused") throw new Error(placed.why);
      return placed.install;
    });
    for (const of of [
      places.map((one) => one.dataDir),
      places.map((one) => one.worktrees),
      places.map((one) => one.socket),
      places.map((one) => one.bundleId),
      places.map((one) => one.ports.gateway),
    ])
      expect(new Set<string | number>(of).size).toBe(places.length);
    expect(places.map((one) => one.bundleId)).not.toContain(
      launchAgentOf(HOME).label,
    );
  }
});

test("a journey's Tend is told nothing of the person running it", () => {
  const env = strangerEnv("/tmp/tend-qa-fern", 5311);
  expect(Object.keys(env).sort()).toEqual([
    "HOME",
    "LANG",
    "PATH",
    "TEND_DEV_PORT",
  ]);
  const dev = devOf({
    env,
    home: env.HOME!,
    accountHome: HOME,
    checkout: CHECKOUT,
    system: "macos",
    leadsTo,
  });
  if (dev.kind !== "daemon-and-page") throw new Error(dev.kind);
  expect(dev.dataDir.startsWith("/tmp/tend-qa-fern/")).toBe(true);
});

test("the app carries neither the journeys nor what starts a Tend in development, and none of its code reaches them", async () => {
  for (const path of ["tests/journeys/main.ts", "apps/app/dev.ts"])
    expect(
      SDK_SOURCES.filter((folder) => !relative(folder, path).startsWith("..")),
    ).toEqual([]);
  const reaching: string[] = [];
  for await (const file of new Bun.Glob(
    "{apps,packages,roles,toolkits,native}/**/*.{ts,tsx,rs}",
  ).scan({ cwd: CHECKOUT })) {
    if (/node_modules|\/target\/|\.test\.tsx?$/.test(file)) continue;
    const text = await Bun.file(`${CHECKOUT}/${file}`).text();
    if (/tests\/journeys|["'/]app\/dev(\.ts)?["']|"\.\/dev"/.test(text))
      reaching.push(file);
  }
  expect(reaching).toEqual([]);
});

test("a page slow to answer is asked once and waited for, and given up on when its Tend ends", async () => {
  const asked = Promise.withResolvers<void>();
  const page = Promise.withResolvers<Response>();
  let times = 0;
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: () => {
      times += 1;
      asked.resolve();
      return times === 1 ? page.promise : new Promise<Response>(() => {});
    },
  });
  try {
    const url = server.url.href;
    const ended = new AbortController();
    const slow = answersAsTend(url, ended.signal);
    await asked.promise;
    page.resolve(new Response('<script src="/src/main.tsx"></script>'));
    expect(await slow).toBe(true);
    expect(times).toBe(1);
    const never = answersAsTend(url, ended.signal);
    ended.abort();
    expect(await never).toBe(false);
  } finally {
    await server.stop(true);
  }
});

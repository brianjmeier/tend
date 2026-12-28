import { mkdir, readFile, writeFile } from "node:fs/promises";
import { connect } from "node:net";
import { createServer } from "node:tls";
import { join } from "node:path";
import { phone, phoneTurnOf } from "../../apps/daemon/src/phone/index";
import { relayHereIn } from "../../apps/daemon/src/phone/test-support/relay-here";
import { serve } from "../../apps/daemon/src/serve/index";
import { pulse } from "../../apps/daemon/src/serve/pulse";
import { startRelay } from "../../apps/relay/src/program";
import { BuildId } from "../../packages/protocol/src/health";
import {
  DATA_STREAM,
  PACKED_DATA_STREAM,
} from "../../packages/protocol/src/phone";
import { refused } from "../../packages/tend/src/answers";
import { fixture } from "../../packages/view/src/fake";
import { realWorld } from "../../packages/world/src/real";

export const upgradeBoard = (step: "old" | "new") => {
  const data = fixture();
  const name = step === "old" ? "Amber Grove" : "Blue Orchard";
  const home = data.tendies.find((tendy) => tendy.parent === null);
  const child = data.tendies.find((tendy) => tendy.parent === home?.id);
  if (!home || !child)
    throw new Error("The upgrade fixture needs a garden under Home");
  return {
    ...data,
    tendies: data.tendies.map((tendy) =>
      tendy === child ? { ...tendy, name } : tendy,
    ),
  };
};

export const admittedDevice = (
  devices: readonly string[],
  expected: string | null,
): string => {
  const [id] = devices;
  if (!id || devices.length !== 1 || (expected !== null && expected !== id))
    throw new Error("The original phone pairing did not survive");
  return id;
};

if (import.meta.main) {
  const [folder, step, tls] = process.argv.slice(2);
  if (!folder || (step !== "old" && step !== "new"))
    throw new Error("Expected fixture folder and old or new");
  const world = realWorld();
  const said = (who: string, line: string) =>
    console.error(
      `${new Date(world.clock.now()).toISOString()} ${who}: ${line}`,
    );
  const read = (name: string) => readFile(join(folder, name), "utf8");
  const put = (name: string, text: string) =>
    writeFile(join(folder, name), text, { mode: 0o600, flag: "wx" });
  if (step === "old") await mkdir(folder, { mode: 0o700 });
  const expected = step === "old" ? null : await read("old.connected");
  const relay = startRelay({
    hostname: "127.0.0.1",
    port: step === "old" || tls ? 0 : Number(await read("port")),
    publicUrl: null,
    clock: world.clock,
    crypto: world.crypto,
    random: world.random,
    report: (line) => said("relay", line),
  });
  let origin = relay.url;
  let port = relay.port;
  if (tls) {
    const server = createServer(
      {
        key: await readFile(join(tls, "key.pem")),
        cert: await readFile(join(tls, "leaf.pem")),
      },
      (client) => {
        const destination = connect(relay.port, "127.0.0.1");
        client.on("error", () => destination.destroy());
        destination.on("error", () => client.destroy());
        client.pipe(destination).pipe(client);
      },
    );
    const listen = step === "old" ? 0 : Number(await read("port"));
    await new Promise<void>((ready, reject) =>
      server.once("error", reject).listen(listen, "127.0.0.1", ready),
    );
    const bound = server.address();
    if (!bound || typeof bound === "string")
      throw new Error("Missing local TLS port");
    port = bound.port;
    origin = "https://127.0.0.1:" + port;
  }
  const app = crypto.randomUUID();
  const closing = new AbortController();
  const front = serve({
    clock: { monotonic: () => 0 },
    drew: () => {},
    held: (_name, run) => run(),
    holds: async () => ({
      kind: "whole",
      status: 403,
      headers: [],
      body: new Uint8Array(),
    }),
    health: {
      status: "ready",
      instance: crypto.randomUUID(),
      build: BuildId.spelled("0.1.77+abcdefabcdef"),
      startedAt: new Date().toISOString(),
    },
    app,
    holder: () => null,
    procedures: [],
    mcp: {
      waiting: () => null,
      list: async () => [],
      call: async () =>
        refused({ kind: "invalid" }, "No tools on this fixture"),
    },
    data: () => upgradeBoard(step),
    startingBoards: () => [],
    live: () => ({ kind: "refused", error: "gone", why: "No live transcript" }),
    terminal: () => ({ kind: "refused", error: "invalid", why: "No terminal" }),
    pulse: pulse(),
    closing: closing.signal,
  });
  let observed = false;
  let reached = false;
  let registered = false;
  const owner = phone({
    world,
    folder: join(folder, "peer"),
    app,
    reach: { home: () => null, declared: () => null },
    relayHere: relayHereIn(world.processes),
    changed: () => {},
    report: (doing, error) =>
      said(
        "phone",
        `${doing}: ${error instanceof Error ? error.message : String(error)}`,
      ),
    serve: async (request) => {
      const reply = await front(request);
      if (request.path === "/v1/health" && reply.status === 200) {
        if (!reached) {
          reached = true;
          await put(step + ".health", "ready");
        }
        if (!registered && (await owner.devices()).length === 1) {
          registered = true;
          await put(step + ".paired", "ready");
        }
      }
      if (
        !observed &&
        request.method === "GET" &&
        (request.path === DATA_STREAM || request.path === PACKED_DATA_STREAM) &&
        reply.status === 200 &&
        reply.kind === "lines"
      ) {
        observed = true;
        const id = admittedDevice(
          (await owner.devices()).map((device) => device.id),
          expected,
        );
        await put(step + ".connected", id);
      }
      return reply;
    },
  });
  const stop = async () => {
    closing.abort();
    owner.stop();
    await relay.stop();
    process.exit(0);
  };
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
  await owner.turn(phoneTurnOf("on", relay.url, "off"));
  for (let attempt = 0; attempt < 200 && owner.state().kind !== "up"; attempt++)
    await Bun.sleep(50);
  if (owner.state().kind !== "up")
    throw new Error("The disposable relay is unavailable");
  if (step === "old") {
    const started = await owner.pair();
    if (started.kind !== "read")
      throw new Error("The disposable peer could not offer pairing");
    const link = new URL(started.answer.link);
    link.searchParams.set("relay", origin);
    await put("port", String(port));
    await put("link", link.toString());
  } else {
    admittedDevice(
      (await owner.devices()).map((device) => device.id),
      expected,
    );
    if ((await owner.shown()).pairing !== null)
      throw new Error(
        "The upgrade must reconnect without another pairing code",
      );
  }
  await put(step + ".ready", "ready");
}

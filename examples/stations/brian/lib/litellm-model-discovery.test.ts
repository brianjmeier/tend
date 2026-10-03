import { expect, test } from "bun:test";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { chmod, lstat, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { createInterface } from "node:readline";

import { testClock } from "../../../../packages/protocol/src/test-clock";
import type { KitTimers } from "tend/kit";

import { LITELLM_MODEL_DISCOVERY_SOURCE } from "./litellm-model-discovery";
import { LITELLM_CATALOG_ORIGIN } from "./litellm-catalog-cache";

type DiscoveryPi = { on(event: string, handler: (...args: any[]) => unknown): void; registerProvider(id: string, config: { models: unknown[] }): void };
const load = async (): Promise<(pi: DiscoveryPi, io: { clock: KitTimers; environment: Readonly<Record<string, string | undefined>> }) => void> =>
  (await import(`data:text/javascript;base64,${Buffer.from(LITELLM_MODEL_DISCOVERY_SOURCE).toString("base64")}`)).registerModelDiscovery;
const START = Date.parse("2026-10-02T12:00:00.000Z");

const baseline = [
  { provider: "litellm", id: "openai/us/existing", name: "Existing", baseUrl: `${LITELLM_CATALOG_ORIGIN}/v1`, api: "openai-completions", reasoning: true, input: ["text"], contextWindow: 128000, maxTokens: 8192, cost: { input: 1, output: 2, cacheRead: 0.1, cacheWrite: 0 }, compat: { supportsReasoningEffort: true } },
];
const published = [
  { id: "openai/us/existing", name: "Existing", reasoning: true, input: ["text"], contextWindow: 128000, maxTokens: 8192, cost: { input: 1.2, output: 2.4, cacheRead: 0.1, cacheWrite: 0 } },
  { id: "openai/us/new", name: "openai/us/new", reasoning: true, input: ["text", "image"], contextWindow: 256000, maxTokens: 16384, cost: { input: 2.2, output: 11, cacheRead: 0.2, cacheWrite: 0 } },
];

const cacheFixture = async () => {
  const root = await realpath(tmpdir());
  const directory = await mkdtemp(join(root, "tend-pi-public-catalog-"));
  const identity = await lstat(directory);
  const ownerMarker = join(directory, ".tend-test-owner");
  const ownerToken = "catalog-fixture-owner";
  await writeFile(ownerMarker, ownerToken, { flag: "wx", mode: 0o600 });
  const markerIdentity = await lstat(ownerMarker);
  const parent = join(directory, "public");
  await mkdir(parent, { mode: 0o700 });
  const path = join(parent, "catalog.json");
  const write = async (models: readonly unknown[], updatedAt = new Date(START).toISOString()) => {
    await writeFile(path, JSON.stringify({ version: 2, updatedAt, models }), { mode: 0o600 });
    await chmod(path, 0o600);
  };
  await write(published);
  const cleanup = async () => {
    const current = await lstat(directory);
    const marker = await lstat(ownerMarker);
    if (
      dirname(directory) !== root ||
      !/^tend-pi-public-catalog-[A-Za-z0-9]{6}$/.test(basename(directory)) ||
      !current.isDirectory() || current.isSymbolicLink() ||
      current.dev !== identity.dev || current.ino !== identity.ino ||
      await realpath(directory) !== directory ||
      !marker.isFile() || marker.isSymbolicLink() ||
      marker.dev !== markerIdentity.dev || marker.ino !== markerIdentity.ino ||
      await readFile(ownerMarker, "utf8") !== ownerToken
    ) throw new Error("Refusing to remove an unverified LiteLLM test directory.");
    await rm(directory, { recursive: true, force: false });
  };
  return { directory, path, write, cleanup };
};

test("two Pi extensions refresh their public routes on the injected clock and restore the baseline for stale data", async () => {
  const fixture = await cacheFixture();
  const clock = testClock({ now: START });
  const kits: Array<{ models: unknown[]; handlers: Map<string, (...args: any[]) => unknown>; next: () => Promise<void> }> = [];
  try {
    await symlink(fixture.directory, join(fixture.directory, "alias-root"));
    for (let index = 0; index < 2; index++) {
      const handlers = new Map<string, (...args: any[]) => unknown>();
      let received: (() => void) | undefined;
      const kit = { models: [...baseline] as unknown[], handlers, next: () => new Promise<void>(resolve => { received = resolve; }) };
      (await load())({
        on: (event, handler) => { handlers.set(event, handler); },
        registerProvider: (_id, config) => { kit.models = config.models; received?.(); received = undefined; },
      }, { clock: { now: clock.now, ...clock.timers }, environment: { TEND_LITELLM_CATALOG_CACHE: join(fixture.directory, "alias-root", "public", "catalog.json") } });
      await handlers.get("session_start")?.({}, { modelRegistry: { getAvailable: () => kit.models, getApiKeyForProvider: () => { throw new Error("Key lookup is forbidden in Pi."); } } });
      expect(kit.models).toHaveLength(2);
      expect(kit.models[1]).toMatchObject({ ...published[1], provider: "litellm", baseUrl: `${LITELLM_CATALOG_ORIGIN}/v1`, api: "openai-completions", compat: { supportsReasoningEffort: true } });
      kits.push(kit);
    }
    await fixture.write(published.slice(0, 1));
    const revoked = Promise.all(kits.map(kit => kit.next()));
    await clock.advance(60 * 60_000);
    await revoked;
    expect(kits.map(kit => kit.models.length)).toEqual([1, 1]);
    await fixture.write(published, new Date(clock.now() - 3 * 60 * 60_000).toISOString());
    const stale = Promise.all(kits.map(kit => kit.next()));
    await clock.advance(60 * 60_000);
    await stale;
    for (const kit of kits) expect(kit.models).toEqual(baseline);
  } finally {
    for (const kit of kits) kit.handlers.get("session_shutdown")?.();
    expect(clock.armed()).toBe(0);
    await fixture.cleanup();
  }
});

test("without a cache path the extension leaves Pi's baseline alone", async () => {
  const clock = testClock({ now: START });
  const handlers = new Map<string, (...args: any[]) => unknown>();
  let models: unknown[] = [...baseline];
  (await load())({ on: (event, handler) => { handlers.set(event, handler); }, registerProvider: (_id, config) => { models = config.models; } }, { clock: { now: clock.now, ...clock.timers }, environment: {} });
  await handlers.get("session_start")?.({}, { modelRegistry: { getAvailable: () => models } });
  await clock.advance(3 * 60 * 60_000);
  expect(models).toEqual(baseline);
  expect(clock.armed()).toBe(0);
  handlers.get("session_shutdown")?.();
});

test.skipIf(!existsSync("/usr/local/bin/pi"))("real Pi RPC accepts a cached new route without inference, key lookup or an extension HTTP call", async () => {
  const fixture = await cacheFixture();
  const directory = fixture.directory;
  const pi = "/usr/local/bin/pi";
  try {
    await writeFile(join(directory, "models.json"), JSON.stringify({ providers: { litellm: { baseUrl: `${LITELLM_CATALOG_ORIGIN}/v1`, api: "openai-completions", apiKey: "fixture-key", models: baseline.map(({ provider: _provider, baseUrl: _baseUrl, api: _api, compat: _compat, ...model }) => model) } } }));
    const extension = join(directory, "litellm-models.js");
    const injectedSource = LITELLM_MODEL_DISCOVERY_SOURCE.slice(0, LITELLM_MODEL_DISCOVERY_SOURCE.indexOf("export default function"));
    await writeFile(extension, injectedSource + `export default pi => registerModelDiscovery(pi, { environment: process.env, clock: { now: () => ${START}, setTimeout: () => 0, clearTimeout: () => {} } })`);
    const child = spawn(pi, ["--mode", "rpc", "--no-extensions", "--no-skills", "--no-context-files", "--no-approve", "--extension", extension, "--session", join(directory, "session.jsonl")], {
      cwd: directory, env: { HOME: directory, PATH: process.env.PATH ?? "/usr/bin:/bin", PI_CODING_AGENT_DIR: directory, PI_OFFLINE: "1", TEND_LITELLM_CATALOG_CACHE: fixture.path }, stdio: ["pipe", "pipe", "pipe"],
    });
    try {
      const responses: unknown[] = [];
      let reads = 0;
      const askModels = () => child.stdin!.write(JSON.stringify({ id: `models-${++reads}`, type: "get_available_models" }) + "\n");
      const done = new Promise<void>((resolve, reject) => {
        createInterface({ input: child.stdout! }).on("line", line => {
          try {
            const value = JSON.parse(line);
            if (value.type !== "response") return;
            responses.push(value);
            if (value.command === "get_available_models") {
              if (value.data?.models?.some((model: { id?: string }) => model.id === "openai/us/new")) child.stdin!.write(JSON.stringify({ id: "set", type: "set_model", provider: "litellm", modelId: "openai/us/new" }) + "\n");
              else if (reads < 20) askModels();
              else reject(new Error("Pi did not publish the cached route"));
            }
            if (value.id === "set") resolve();
          } catch { /* Pi may write non-RPC startup output. */ }
        });
        child.on("exit", () => { reject(new Error("Pi RPC exited before answering model reads")); });
      });
      askModels();
      await done;
      expect(responses).toContainEqual(expect.objectContaining({ id: "set", command: "set_model", success: true }));
    } finally { child.kill("SIGTERM"); }
  } finally { await fixture.cleanup(); }
}, 20_000);

import { expect, test } from "bun:test";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { chmod, lstat, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { createInterface } from "node:readline";

import { LITELLM_MODEL_DISCOVERY_SOURCE } from "./litellm-model-discovery";
import { LITELLM_CATALOG_ORIGIN } from "./litellm-catalog-cache";

const load = async (): Promise<(pi: { on(event: string, handler: (...args: any[]) => unknown): void; registerProvider(id: string, config: { models: unknown[] }): void }) => void> =>
  (await import(`data:text/javascript;base64,${Buffer.from(LITELLM_MODEL_DISCOVERY_SOURCE).toString("base64")}`)).default;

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
  const ownerToken = randomUUID();
  await writeFile(ownerMarker, ownerToken, { flag: "wx", mode: 0o600 });
  const markerIdentity = await lstat(ownerMarker);
  const parent = join(directory, "public");
  await mkdir(parent, { mode: 0o700 });
  const path = join(parent, "catalog.json");
  const write = async (models: readonly unknown[], updatedAt = new Date().toISOString()) => {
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

test("two live Pi children read the public cache, remove a revoked route, and make zero key or HTTP calls", async () => {
  const fixture = await cacheFixture();
  const priorPath = process.env.TEND_LITELLM_CATALOG_CACHE;
  const originalFetch = globalThis.fetch;
  const originalSetInterval = globalThis.setInterval;
  const originalClearInterval = globalThis.clearInterval;
  const ticks: Array<{ run: () => void; delay: number }> = [];
  let fetchCalls = 0;
  let keyCalls = 0;
  globalThis.fetch = (async () => { fetchCalls++; throw new Error("The Pi extension must not make an HTTP request."); }) as unknown as typeof fetch;
  globalThis.setInterval = ((run: () => void, delay: number) => { ticks.push({ run, delay }); return { unref() {} } as unknown as ReturnType<typeof setInterval>; }) as typeof setInterval;
  globalThis.clearInterval = (() => {}) as typeof clearInterval;
  await symlink(fixture.directory, join(fixture.directory, "alias-root"));
  process.env.TEND_LITELLM_CATALOG_CACHE = join(fixture.directory, "alias-root", "public", "catalog.json");
  try {
    const children = [];
    for (let index = 0; index < 2; index++) {
      let models: unknown[] = [...baseline];
      const handlers = new Map<string, (...args: any[]) => unknown>();
      const registrations: unknown[][] = [];
      (await load())({ on: (event, handler) => { handlers.set(event, handler) }, registerProvider: (id, config) => { expect(id).toBe("litellm"); models = config.models; registrations.push(config.models) } });
      const ctx = { modelRegistry: { getAvailable: () => models, getApiKeyForProvider: () => { keyCalls++; throw new Error("Key lookup is forbidden in Pi.") } } };
      await handlers.get("session_start")?.({}, ctx);
      expect(models).toHaveLength(2);
      expect(models[1]).toMatchObject({ ...published[1], provider: "litellm", baseUrl: `${LITELLM_CATALOG_ORIGIN}/v1`, api: "openai-completions", compat: { supportsReasoningEffort: true } });
      children.push({ handlers, registrations });
    }
    expect(ticks.map(timer => timer.delay)).toEqual([60 * 60_000, 60 * 60_000]);
    expect([fetchCalls, keyCalls]).toEqual([0, 0]);
    await fixture.write(published.slice(0, 1));
    for (const timer of ticks) await timer.run();
    for (let attempt = 0; attempt < 50 && children.some(child => child.registrations.length < 2); attempt++) await new Promise<void>(resolve => setTimeout(resolve, 10));
    expect(children.map(child => child.registrations.at(-1)?.length)).toEqual([1, 1]);
    expect([fetchCalls, keyCalls]).toEqual([0, 0]);
    await fixture.write(published, new Date(Date.now() - 3 * 60 * 60_000).toISOString());
    for (const timer of ticks) timer.run();
    for (let attempt = 0; attempt < 50 && children.some(child => child.registrations.length < 3); attempt++) await new Promise<void>(resolve => setTimeout(resolve, 10));
    expect(children.map(child => (child.registrations.at(-1)?.[0] as { cost: { input: number } })?.cost.input)).toEqual([1, 1]);
    expect([fetchCalls, keyCalls]).toEqual([0, 0]);
    for (const child of children) child.handlers.get("session_shutdown")?.();
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.setInterval = originalSetInterval;
    globalThis.clearInterval = originalClearInterval;
    if (priorPath === undefined) delete process.env.TEND_LITELLM_CATALOG_CACHE;
    else process.env.TEND_LITELLM_CATALOG_CACHE = priorPath;
    await fixture.cleanup();
  }
});

test("without the future cache-path environment, alpha.48 loads the extension as a no-op", async () => {
  const priorPath = process.env.TEND_LITELLM_CATALOG_CACHE;
  delete process.env.TEND_LITELLM_CATALOG_CACHE;
  try {
    let reads = 0;
    let registered = 0;
    const handlers = new Map<string, (...args: any[]) => unknown>();
    (await load())({ on: (event, handler) => { handlers.set(event, handler) }, registerProvider: () => { registered++ } });
    await handlers.get("session_start")?.({}, { modelRegistry: { getAvailable: () => { reads++; return baseline } } });
    expect([reads, registered]).toEqual([0, 0]);
    handlers.get("session_shutdown")?.();
  } finally {
    if (priorPath === undefined) delete process.env.TEND_LITELLM_CATALOG_CACHE;
    else process.env.TEND_LITELLM_CATALOG_CACHE = priorPath;
  }
});

test.skipIf(!existsSync("/usr/local/bin/pi"))("real Pi RPC accepts a cached new route without inference, key lookup or an extension HTTP call", async () => {
  const fixture = await cacheFixture();
  const directory = fixture.directory;
  const pi = "/usr/local/bin/pi";
  try {
    await writeFile(join(directory, "models.json"), JSON.stringify({ providers: { litellm: { baseUrl: `${LITELLM_CATALOG_ORIGIN}/v1`, api: "openai-completions", apiKey: "fixture-key", models: baseline.map(({ provider: _provider, baseUrl: _baseUrl, api: _api, compat: _compat, ...model }) => model) } } }));
    const extension = join(directory, "litellm-models.js");
    await writeFile(extension, LITELLM_MODEL_DISCOVERY_SOURCE);
    const child = spawn(pi, ["--mode", "rpc", "--no-extensions", "--no-skills", "--no-context-files", "--no-approve", "--extension", extension, "--session", join(directory, "session.jsonl")], {
      cwd: directory, env: { HOME: directory, PATH: process.env.PATH ?? "/usr/bin:/bin", PI_CODING_AGENT_DIR: directory, PI_OFFLINE: "1", TEND_LITELLM_CATALOG_CACHE: fixture.path }, stdio: ["pipe", "pipe", "pipe"],
    });
    try {
      const responses: unknown[] = [];
      let reads = 0;
      const askModels = () => child.stdin!.write(JSON.stringify({ id: `models-${++reads}`, type: "get_available_models" }) + "\n");
      const done = new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error("Pi RPC did not answer cached model reads")), 20_000);
        createInterface({ input: child.stdout! }).on("line", line => {
          try {
            const value = JSON.parse(line);
            if (value.type !== "response") return;
            responses.push(value);
            if (value.command === "get_available_models") {
              if (value.data?.models?.some((model: { id?: string }) => model.id === "openai/us/new")) child.stdin!.write(JSON.stringify({ id: "set", type: "set_model", provider: "litellm", modelId: "openai/us/new" }) + "\n");
              else if (reads < 20) setTimeout(askModels, 200);
              else { clearTimeout(timeout); reject(new Error("Pi did not publish the cached route")); }
            }
            if (value.id === "set") { clearTimeout(timeout); resolve(); }
          } catch { /* Pi may write non-RPC startup output. */ }
        });
        child.on("exit", () => { clearTimeout(timeout); reject(new Error("Pi RPC exited before answering model reads")); });
      });
      askModels();
      await done;
      expect(responses).toContainEqual(expect.objectContaining({ id: "set", command: "set_model", success: true }));
    } finally { child.kill("SIGTERM"); }
  } finally { await fixture.cleanup(); }
});

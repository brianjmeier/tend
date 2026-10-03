import { testClock } from "../../../../packages/protocol/src/test-clock";
import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { chmod, lstat, mkdir, mkdtemp, readFile, realpath, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createLiteLLMCatalogCache, LITELLM_CATALOG_ORIGIN, LITELLM_CATALOG_PATHS, LITELLM_CATALOG_REFRESH_MS, privatePiSource, readPrivatePiModelsConfig, type CatalogFetch } from "./litellm-catalog-cache";
import type { ManagedCommandHost, ManagedCommandRunner } from "./managed-command";

const FIXTURE_COMMAND_SHA256 = createHash("sha256").update("!fixture-key-command", "utf8").digest("hex");
type CatalogOptions = Parameters<typeof createLiteLLMCatalogCache>[0];
const fixtureCatalog = (options: Partial<CatalogOptions> & Pick<CatalogOptions, "environment"> & { runCommand?: ManagedCommandRunner["run"] }) => {
  const clock = testClock({ startsAt: options.now?.() ?? 0 });
  return createLiteLLMCatalogCache({
    now: clock.now, timers: clock.timers, fetcher: async () => { throw new Error("No HTTP on this reader."); },
    wait: clock.wait, runnerFor: () => ({ run: options.runCommand ?? (async () => { throw new Error("No command on this reader."); }) }),
    ...options, commandSha256: FIXTURE_COMMAND_SHA256,
  });
};

const fixture = async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "tend-litellm-catalog-")));
  const pi = join(root, "pi");
  await mkdir(pi, { mode: 0o700 });
  await chmod(pi, 0o775);
  const ids = Array.from({ length: 33 }, (_, index) => `openai/us/model-${index}`);
  await writeFile(join(pi, "models.json"), JSON.stringify({ providers: { litellm: {
    baseUrl: `${LITELLM_CATALOG_ORIGIN}/v1`, apiKey: "!fixture-key-command",
    models: ids.slice(0, 30).map(id => ({ id, name: `Named ${id}`, reasoning: true, input: ["text", "image"], contextWindow: 128000, maxTokens: 8192, cost: { input: 1, output: 2, cacheRead: 0.1, cacheWrite: 0 } })),
  } } }));
  await chmod(join(pi, "models.json"), 0o664);
  const environment = { HOME: root, XDG_STATE_HOME: root, PI_CODING_AGENT_DIR: pi };
  const runner: ManagedCommandRunner = { run: async argv => {
    expect(argv).toEqual(["/bin/sh", "-c", "fixture-key-command"]);
    return { exitCode: 0, stdout: "fixture-key\n", stderr: "" };
  } };
  const requests: string[] = [];
  let fail = false;
  let incomplete = false;
  let missingPrice = false;
  let missingOutputTokens = false;
  let missingBoolean = false;
  const commands: string[][] = [];
  const fetcher: CatalogFetch = async (input, init) => {
    const request = new Request(input, init);
    requests.push(request.url);
    expect(request.method).toBe("GET");
    expect(request.redirect).toBe("error");
    expect(request.headers.get("Authorization")).toBe("Bearer fixture-key");
    if (fail) return new Response("unavailable", { status: 503 });
    return Response.json(request.url.endsWith("/models")
      ? { data: ids.map(id => ({ id, mode: "chat" })) }
      : { data: (incomplete ? ids.slice(0, -1) : ids).map((id, index) => ({ model_name: id, model_info: { mode: "chat", ...(missingPrice && index === 0 ? {} : { input_cost_per_token: 0.000001 + index * 0.00000001 }), output_cost_per_token: 0.000002,
        max_input_tokens: index === 0 ? 32000 : 128000, ...(missingOutputTokens && index === 0 ? {} : { max_output_tokens: index === 0 ? 1024 : 8192 }), supports_reasoning: index !== 0,
        ...(missingBoolean && index === 0 ? {} : { supports_vision: false }) } })) });
  };
  const countingRunner: ManagedCommandRunner = { run: async (...args) => { commands.push([...args[0]]); return runner.run(...args); } };
  return { root, ids, environment, runner: countingRunner, fetcher, requests, commands, fail: () => { fail = true }, incomplete: () => { incomplete = true }, missingPrice: () => { missingPrice = true }, missingOutputTokens: () => { missingOutputTokens = true }, missingBoolean: () => { missingBoolean = true }, remove: (id: string) => { ids.splice(ids.indexOf(id), 1) } };
};

test("the single managed catalog read publishes 33 public routes, then removes a revoked route on the next complete refresh", async () => {
  const world = await fixture();
  let clock = Date.parse("2026-09-25T18:00:00.000Z");
  try {
    const writer = fixtureCatalog({ environment: world.environment, fetcher: world.fetcher, now: () => clock });
    const reader = fixtureCatalog({ environment: world.environment, now: () => clock });
    await expect(reader.read({ signal: new AbortController().signal })).rejects.toThrow(/unavailable/);
    await writer.refresh(world.runner, new AbortController().signal);
    const first = await reader.read({ signal: new AbortController().signal });
    expect(first.rows).toHaveLength(33);
    expect(first).toMatchObject({ updatedAt: "2026-09-25T18:00:00.000Z", stale: false, selectable: true });
    expect(first.rows[0]).toEqual({ provider: "litellm", id: "openai/us/model-0", name: "Named openai/us/model-0", cost: { input: 1, output: 2 },
      contextWindow: 32_000, maxTokens: 1_024, reasoning: false, input: ["text"] });
    expect(first.rows.at(-1)).toMatchObject({ id: "openai/us/model-9", cost: { input: 1.09, output: 2 } });
    expect(world.requests.sort()).toEqual(LITELLM_CATALOG_PATHS.map(path => `${LITELLM_CATALOG_ORIGIN}${path}`).sort());
    const cachePath = join(world.root, "tend", "workers", "model-catalog", "catalog.json");
    const attemptPath = join(world.root, "tend", "workers", "model-catalog", "attempt.json");
    const file = await readFile(cachePath, "utf8");
    expect((await lstat(cachePath)).mode & 0o777).toBe(0o600);
    expect(file).not.toContain("fixture-key");
    expect(file).not.toContain(LITELLM_CATALOG_ORIGIN);
    expect(file).not.toContain("apiKey");
    expect((await lstat(attemptPath)).mode & 0o777).toBe(0o600);
    expect(JSON.parse(await readFile(attemptPath, "utf8"))).toEqual({ version: 1, attemptedAt: "2026-09-25T18:00:00.000Z" });
    expect(JSON.parse(file).models).toHaveLength(33);
    expect(JSON.parse(file).models[0]).toMatchObject({ contextWindow: 32000, maxTokens: 1024, reasoning: false, input: ["text"] });
    expect(JSON.parse(file).models[32]).toMatchObject({ id: "openai/us/model-9", contextWindow: 128000, maxTokens: 8192, cost: { input: 1.09, output: 2 } });
    world.remove("openai/us/model-32");
    clock += LITELLM_CATALOG_REFRESH_MS;
    await writer.refresh(world.runner, new AbortController().signal);
    const next = await reader.read({ signal: new AbortController().signal });
    expect(next.rows).toHaveLength(32);
    expect(next.rows.some(row => row.id === "openai/us/model-32")).toBe(false);
    expect(next.stale).toBe(false);
  } finally { await rm(world.root, { recursive: true, force: true }); }
});

test("a failed hourly refresh keeps the complete list but marks its prices and routes stale", async () => {
  const world = await fixture();
  let clock = Date.parse("2026-09-25T18:00:00.000Z");
  try {
    const catalog = fixtureCatalog({ environment: world.environment, fetcher: world.fetcher, now: () => clock });
    await catalog.refresh(world.runner, new AbortController().signal);
    world.remove("openai/us/model-32");
    world.incomplete();
    clock += LITELLM_CATALOG_REFRESH_MS + 1;
    await catalog.refresh(world.runner, new AbortController().signal);
    const stale = await catalog.read({ signal: new AbortController().signal });
    expect(stale.rows).toHaveLength(33);
    expect(stale.rows.some(row => row.id === "openai/us/model-32")).toBe(true);
    expect(stale.updatedAt).toBe("2026-09-25T18:00:00.000Z");
    expect(stale.stale).toBe(true);
    expect(stale.selectable).toBe(true);
    const requestsBeforeAuthFailure = world.requests.length;
    await catalog.refresh({ run: async () => ({ exitCode: 1, stdout: "", stderr: "private failure" }) }, new AbortController().signal);
    expect(world.requests).toHaveLength(requestsBeforeAuthFailure);
    expect((await catalog.read({ signal: new AbortController().signal })).rows).toHaveLength(33);
    clock += LITELLM_CATALOG_REFRESH_MS + 1;
    const expired = await catalog.read({ signal: new AbortController().signal });
    expect(expired.rows).toHaveLength(33);
    expect(expired.selectable).toBe(false);
  } finally { await rm(world.root, { recursive: true, force: true }); }
});

test("missing current price refuses a fresh timestamp even when Pi's static config has an old rate", async () => {
  const world = await fixture();
  let clock = Date.parse("2026-09-25T18:00:00.000Z");
  try {
    const catalog = fixtureCatalog({ environment: world.environment, fetcher: world.fetcher, now: () => clock });
    await catalog.refresh(world.runner, new AbortController().signal);
    world.missingPrice();
    clock += LITELLM_CATALOG_REFRESH_MS;
    await catalog.refresh(world.runner, new AbortController().signal);
    const answer = await catalog.read({ signal: new AbortController().signal });
    expect(answer.rows).toHaveLength(33);
    expect(answer.updatedAt).toBe("2026-09-25T18:00:00.000Z");
    expect(answer.stale).toBe(true);
  } finally { await rm(world.root, { recursive: true, force: true }); }
});

test("missing current output limit refuses a fresh timestamp instead of publishing Pi's larger static limit", async () => {
  const world = await fixture();
  let clock = Date.parse("2026-09-25T18:00:00.000Z");
  try {
    const catalog = fixtureCatalog({ environment: world.environment, fetcher: world.fetcher, now: () => clock });
    await catalog.refresh(world.runner, new AbortController().signal);
    world.missingOutputTokens();
    clock += LITELLM_CATALOG_REFRESH_MS;
    await catalog.refresh(world.runner, new AbortController().signal);
    const answer = await catalog.read({ signal: new AbortController().signal });
    expect(answer.rows).toHaveLength(33);
    expect(answer.updatedAt).toBe("2026-09-25T18:00:00.000Z");
    expect(answer.stale).toBe(true);
  } finally { await rm(world.root, { recursive: true, force: true }); }
});

test("missing current vision declaration refuses a fresh timestamp instead of inheriting static image support", async () => {
  const world = await fixture();
  let clock = Date.parse("2026-09-25T18:00:00.000Z");
  try {
    const catalog = fixtureCatalog({ environment: world.environment, fetcher: world.fetcher, now: () => clock });
    await catalog.refresh(world.runner, new AbortController().signal);
    world.missingBoolean();
    clock += LITELLM_CATALOG_REFRESH_MS;
    await catalog.refresh(world.runner, new AbortController().signal);
    const answer = await catalog.read({ signal: new AbortController().signal });
    expect(answer.rows).toHaveLength(33);
    expect(answer.updatedAt).toBe("2026-09-25T18:00:00.000Z");
    expect(answer.stale).toBe(true);
  } finally { await rm(world.root, { recursive: true, force: true }); }
});

test.each(["https://other.example/v1", `${LITELLM_CATALOG_ORIGIN}/v2`])("a changed configured endpoint %s is refused before any authenticated metadata request", async baseUrl => {
  const world = await fixture();
  try {
    await writeFile(join(world.environment.PI_CODING_AGENT_DIR, "models.json"), JSON.stringify({ providers: { litellm: { baseUrl, apiKey: "!fixture-key-command", models: [{ id: "openai/us/model-0" }] } } }));
    const catalog = fixtureCatalog({ environment: world.environment, fetcher: world.fetcher });
    await catalog.refresh(world.runner, new AbortController().signal);
    expect(world.requests).toEqual([]);
    await expect(catalog.read({ signal: new AbortController().signal })).rejects.toThrow(/unavailable/);
  } finally { await rm(world.root, { recursive: true, force: true }); }
});

test("Pi's credential-command source tolerates the current shared mode but refuses world writes, symlinks, owner mismatch and an inode swap", async () => {
  const world = await fixture();
  const directory = world.environment.PI_CODING_AGENT_DIR;
  const file = join(directory, "models.json");
  try {
    const contents = await readFile(file);
    await expect(readPrivatePiModelsConfig(directory)).resolves.toBeDefined();
    await chmod(file, 0o666);
    await expect(readPrivatePiModelsConfig(directory)).rejects.toThrow(/unavailable/);
    await chmod(file, 0o664);
    const owned = await lstat(file);
    expect(privatePiSource({ uid: owned.uid + 1, mode: owned.mode, nlink: owned.nlink, size: owned.size,
      isFile: () => true, isDirectory: () => false, isSymbolicLink: () => false }, "file", owned.uid)).toBe(false);
    await rm(file);
    await writeFile(join(world.root, "other-models.json"), contents, { mode: 0o600 });
    await symlink(join(world.root, "other-models.json"), file);
    await expect(readPrivatePiModelsConfig(directory)).rejects.toThrow(/unavailable/);
    await rm(file);
    await writeFile(file, contents, { mode: 0o600 });
    await expect(readPrivatePiModelsConfig(directory, async () => {
      await rename(file, join(directory, "old-models.json"));
      await writeFile(file, contents, { mode: 0o600 });
    })).rejects.toThrow(/unavailable/);
    const linkedParent = join(world.root, "linked-pi");
    await symlink(directory, linkedParent);
    await expect(readPrivatePiModelsConfig(linkedParent)).rejects.toThrow(/unavailable/);
  } finally { await rm(world.root, { recursive: true, force: true }); }
});

test("a group edit changing the reviewed credential command is refused before any process or GET", async () => {
  const world = await fixture();
  let clock = Date.parse("2026-09-25T18:00:00.000Z");
  try {
    const catalog = fixtureCatalog({ environment: world.environment, fetcher: world.fetcher, now: () => clock });
    await catalog.refresh(world.runner, new AbortController().signal);
    const file = join(world.environment.PI_CODING_AGENT_DIR, "models.json");
    const config = JSON.parse(await readFile(file, "utf8"));
    config.providers.litellm.apiKey = "!changed-command";
    await writeFile(file, JSON.stringify(config));
    clock += LITELLM_CATALOG_REFRESH_MS;
    await catalog.refresh(world.runner, new AbortController().signal);
    expect(world.commands).toHaveLength(1);
    expect(world.requests).toHaveLength(2);
    expect((await catalog.read({ signal: new AbortController().signal })).updatedAt).toBe("2026-09-25T18:00:00.000Z");
  } finally { await rm(world.root, { recursive: true, force: true }); }
});

test("one managed watcher refreshes immediately, then waits exactly one hour and tears down", async () => {
  const world = await fixture();
  let clock = Date.parse("2026-09-25T18:00:00.000Z");
  const delays: number[] = [];
  let next: (() => void) | undefined;
  let stop: (() => void | Promise<void>) | undefined;
  let joined: Promise<unknown> | undefined;
  const until = async (predicate: () => boolean) => {
    for (let attempt = 0; attempt < 100 && !predicate(); attempt++) await new Promise<void>(resolve => setTimeout(resolve, 10));
    expect(predicate()).toBe(true);
  };
  try {
    const catalog = fixtureCatalog({ environment: world.environment, fetcher: world.fetcher, runCommand: world.runner.run, now: () => clock,
      wait: (ms, signal) => {
        delays.push(ms);
        return new Promise<void>(resolve => {
          const done = () => { signal.removeEventListener("abort", done); resolve(); };
          next = done;
          signal.addEventListener("abort", done, { once: true });
        });
      },
    });
    const tend: ManagedCommandHost = { manage: start => {
      const managed = start();
      stop = managed.teardown;
      joined = managed.result;
      return managed.result;
    } };
    catalog.watch(tend);
    catalog.watch(tend);
    await until(() => delays.length === 1);
    expect(world.requests).toHaveLength(2);
    expect(world.commands).toHaveLength(1);
    expect(delays).toEqual([LITELLM_CATALOG_REFRESH_MS]);
    clock += LITELLM_CATALOG_REFRESH_MS;
    next?.();
    await until(() => delays.length === 2);
    expect(world.requests).toHaveLength(4);
    expect(world.commands).toHaveLength(2);
    await stop?.();
    await joined;
    expect(delays).toEqual([LITELLM_CATALOG_REFRESH_MS, LITELLM_CATALOG_REFRESH_MS]);
  } finally { await rm(world.root, { recursive: true, force: true }); }
});

test("a failed first refresh consumes the hourly allowance across Workers reloads", async () => {
  const world = await fixture();
  let clock = Date.parse("2026-09-25T18:00:00.000Z");
  let stop: (() => void | Promise<void>) | undefined;
  let joined: Promise<unknown> | undefined;
  let waited: number | undefined;
  const until = async (predicate: () => boolean) => {
    for (let attempt = 0; attempt < 50 && !predicate(); attempt++) await new Promise<void>(resolve => setTimeout(resolve, 10));
    expect(predicate()).toBe(true);
  };
  const reload = async () => {
    waited = undefined;
    const catalog = fixtureCatalog({ environment: world.environment, fetcher: world.fetcher, now: () => clock, runCommand: world.runner.run,
      wait: (ms, signal) => {
        waited = ms;
        return new Promise<void>(resolve => signal.addEventListener("abort", () => resolve(), { once: true }));
      },
    });
    const tend: ManagedCommandHost = { manage: start => {
      const managed = start();
      stop = managed.teardown;
      joined = managed.result;
      return managed.result;
    } };
    catalog.watch(tend);
    await until(() => waited !== undefined);
    await stop?.();
    await joined;
  };
  try {
    world.fail();
    const first = fixtureCatalog({ environment: world.environment, fetcher: world.fetcher, now: () => clock });
    await first.refresh(world.runner, new AbortController().signal);
    expect(world.commands).toHaveLength(1);
    expect(world.requests).toHaveLength(2);
    await expect(first.read({ signal: new AbortController().signal })).rejects.toThrow(/unavailable/);
    clock += 10 * 60_000;
    await reload();
    expect(waited).toBe(50 * 60_000);
    expect(world.commands).toHaveLength(1);
    expect(world.requests).toHaveLength(2);
    clock += 50 * 60_000;
    await reload();
    expect(waited).toBe(LITELLM_CATALOG_REFRESH_MS);
    expect(world.commands).toHaveLength(2);
    expect(world.requests).toHaveLength(4);
  } finally { await rm(world.root, { recursive: true, force: true }); }
});

test("a failed attempt-directory sync refuses the credential command and both GETs", async () => {
  const world = await fixture();
  try {
    const catalog = fixtureCatalog({ environment: world.environment, fetcher: world.fetcher, runCommand: world.runner.run,
      syncAttemptDirectory: async () => { throw new Error("fixture sync failure"); },
    });
    await catalog.refresh(world.runner, new AbortController().signal);
    expect(world.commands).toHaveLength(0);
    expect(world.requests).toHaveLength(0);
    await expect(catalog.read({ signal: new AbortController().signal })).rejects.toThrow(/unavailable/);
  } finally { await rm(world.root, { recursive: true, force: true }); }
});

test("a station reload inside the hour waits for the cached due time without another key command or GET", async () => {
  const world = await fixture();
  let clock = Date.parse("2026-09-25T18:00:00.000Z");
  let stop: (() => void | Promise<void>) | undefined;
  let joined: Promise<unknown> | undefined;
  let waited: number | undefined;
  try {
    const first = fixtureCatalog({ environment: world.environment, fetcher: world.fetcher, now: () => clock });
    await first.refresh(world.runner, new AbortController().signal);
    expect(world.commands).toHaveLength(1);
    expect(world.requests).toHaveLength(2);
    clock += 10 * 60_000;
    const reloaded = fixtureCatalog({ environment: world.environment, fetcher: world.fetcher, now: () => clock, runCommand: world.runner.run,
      wait: (ms, signal) => {
        waited = ms;
        return new Promise<void>(resolve => signal.addEventListener("abort", () => resolve(), { once: true }));
      },
    });
    const tend: ManagedCommandHost = { manage: start => {
      const managed = start();
      stop = managed.teardown;
      joined = managed.result;
      return managed.result;
    } };
    reloaded.watch(tend);
    for (let attempt = 0; attempt < 50 && waited === undefined; attempt++) await new Promise<void>(resolve => setTimeout(resolve, 10));
    expect(waited).toBe(50 * 60_000);
    expect(world.commands).toHaveLength(1);
    expect(world.requests).toHaveLength(2);
    await stop?.();
    await joined;
  } finally { await rm(world.root, { recursive: true, force: true }); }
});

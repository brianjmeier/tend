/** Brian's one devbox LiteLLM metadata observer. Workers owns the managed
 * refresh; every context's Pi adapter reads the same public cache at rest.
 * The key and configured endpoint stay on the devbox and never enter the
 * cache, a Tend draw, a wire answer or a diagnostic. */

import { createHash } from "node:crypto";
import { constants, type Stats } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import type { AgentModelCatalog, AgentModelCatalogRow } from "tend";

import { createManagedCommandRunner, type ManagedCommandHost, type ManagedCommandRunner } from "./managed-command";
import { assertPrivateDirectory, ensurePrivateDirectory, readPrivateJson, stateRoot, syncPrivateDirectory, writePrivateJson } from "./private-state";

export const LITELLM_CATALOG_REFRESH_MS = 60 * 60_000;
export const LITELLM_CATALOG_ORIGIN = "https://litellm-proxy-veovcvckyq-uw.a.run.app";
export const LITELLM_CATALOG_PATHS = ["/v1/models", "/v1/model/info"] as const;
/** SHA-256 of the reviewed literal `apiKey: "!…"` source in Pi's config;
 * no changed command can execute even though the current file is group-writable. */
export const LITELLM_KEY_COMMAND_SHA256 = "97edafd5ae6d573db73b3d71d482761355acbfc0ac1af78143f647f6beaa021d";
export type CatalogFetch = (input: string, init: RequestInit) => Promise<Response>;

const CACHE_FILE = "catalog.json";
const ATTEMPT_FILE = "attempt.json";
export const LITELLM_CACHE_VERSION = 2;
const MAX_BYTES = 512 * 1024;
const MAX_MODELS = 512;
const ROUTE = /^[A-Za-z0-9][A-Za-z0-9._-]*(?:\/[A-Za-z0-9][A-Za-z0-9._-]*)+$/;
const unavailable = () => new Error("The model catalog is unavailable; retry shortly.");
const record = (value: unknown): Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const route = (value: unknown): value is string => typeof value === "string" && value.length <= 200 && ROUTE.test(value);
const publicRate = (value: unknown): number | undefined => typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
const positive = (value: unknown): number | undefined => typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : undefined;
const tokenRate = (value: unknown): number | undefined => {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || !Number.isFinite(value * 1_000_000)) return undefined;
  return Number((value * 1_000_000).toFixed(6));
};

/** Enough public Pi facts to register a route; the live extension supplies
 * the trusted provider's base URL, API and compatibility from Pi's baseline. */
export type PublicPiCatalogModel = {
  readonly id: string;
  readonly name: string;
  readonly reasoning: boolean;
  readonly input: readonly ("text" | "image")[];
  readonly contextWindow: number;
  readonly maxTokens: number;
  readonly cost: { readonly input: number; readonly output: number; readonly cacheRead: number; readonly cacheWrite: number };
};

const suffix = (id: string): string => id.slice(id.lastIndexOf("/") + 1);
const upstream = (id: string): string => id.slice(0, id.indexOf("/"));
const prefixScore = (left: string, right: string): number => {
  let score = 0;
  while (score < left.length && score < right.length && left[score] === right[score]) score++;
  return score + (left.slice(left.lastIndexOf("-")) === right.slice(right.lastIndexOf("-")) ? 100 : 0);
};
const templateFor = (id: string, baseline: readonly Record<string, unknown>[]): Record<string, unknown> | undefined =>
  (baseline.some(model => typeof model.id === "string" && upstream(model.id) === upstream(id))
    ? baseline.filter(model => typeof model.id === "string" && upstream(model.id) === upstream(id)) : [...baseline])
    .sort((left, right) => prefixScore(suffix(id), suffix(String(right.id))) - prefixScore(suffix(id), suffix(String(left.id))))[0];

const privateDirectory = (environment: NodeJS.ProcessEnv): string => stateRoot(environment, "workers", "model-catalog");
const piDirectory = (environment: NodeJS.ProcessEnv): string => environment.PI_CODING_AGENT_DIR ?? join(environment.HOME || homedir(), ".pi", "agent");

/** The credential command is only read from the owner's private Pi file.
 * The pre-open identity and the opened descriptor must agree, so replacing
 * the name between checks cannot make this watcher execute a new command. */
export const privatePiSource = (info: Pick<Stats, "uid" | "mode" | "nlink" | "size" | "isFile" | "isDirectory" | "isSymbolicLink">, kind: "file" | "directory", uid = process.getuid?.()): boolean =>
  (uid === undefined || info.uid === uid) && (info.mode & 0o002) === 0 && !info.isSymbolicLink() &&
  (kind === "directory" ? info.isDirectory() : info.isFile() && info.nlink === 1 && info.size <= MAX_BYTES);

export const readPrivatePiModelsConfig = async (directory: string, beforeOpen?: () => Promise<void>): Promise<unknown> => {
  const requested = resolve(directory);
  const namedParent = await lstat(requested);
  if (!privatePiSource(namedParent, "directory")) throw unavailable();
  /* An ancestor may be an alias (the current devbox is); use the one
     resolved directory for all file I/O and prove the alias still points to
     it afterwards. The direct Pi directory itself may never be a symlink. */
  const canonical = await realpath(requested);
  const parent = await lstat(canonical);
  if (!privatePiSource(parent, "directory") || parent.dev !== namedParent.dev || parent.ino !== namedParent.ino) throw unavailable();
  const path = join(canonical, "models.json");
  const named = await lstat(path);
  if (!privatePiSource(named, "file")) throw unavailable();
  await beforeOpen?.();
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const opened = await handle.stat();
    if (!privatePiSource(opened, "file") || opened.dev !== named.dev || opened.ino !== named.ino) throw unavailable();
    const bytes = await handle.readFile();
    const after = await handle.stat();
    if (bytes.byteLength > MAX_BYTES || after.dev !== opened.dev || after.ino !== opened.ino || after.size !== opened.size || after.mtimeMs !== opened.mtimeMs || after.ctimeMs !== opened.ctimeMs) throw unavailable();
    const stillNamed = await lstat(requested);
    const stillCanonical = await lstat(canonical);
    if (!privatePiSource(stillNamed, "directory") || !privatePiSource(stillCanonical, "directory") ||
      stillNamed.dev !== namedParent.dev || stillNamed.ino !== namedParent.ino || stillCanonical.dev !== parent.dev || stillCanonical.ino !== parent.ino || await realpath(requested) !== canonical) throw unavailable();
    return JSON.parse(bytes.toString("utf8")) as unknown;
  } finally { await handle.close(); }
};

const configuredProvider = async (environment: NodeJS.ProcessEnv): Promise<Record<string, unknown>> => {
  const provider = record(record(await readPrivatePiModelsConfig(piDirectory(environment))).providers).litellm;
  const config = record(provider);
  if (typeof config.baseUrl !== "string") throw unavailable();
  const url = new URL(config.baseUrl);
  if (url.origin !== LITELLM_CATALOG_ORIGIN || !["/v1", "/v1/"].includes(url.pathname) || url.search !== "" || url.hash !== "" || url.username !== "" || url.password !== "") throw unavailable();
  if (!Array.isArray(config.models) || config.models.length === 0 || config.models.length > MAX_MODELS) throw unavailable();
  return config;
};

const keyFor = async (configured: Record<string, unknown>, runner: ManagedCommandRunner, signal: AbortSignal, expectedHash: string): Promise<string> => {
  const given = configured.apiKey;
  if (typeof given !== "string" || !given.startsWith("!") || given.length < 2 || given.length > 4096) throw unavailable();
  if (createHash("sha256").update(given, "utf8").digest("hex") !== expectedHash) throw unavailable();
  const result = await runner.run(["/bin/sh", "-c", given.slice(1)], { timeoutMs: 4_000, signal });
  if (result.exitCode !== 0) throw unavailable();
  const key = result.stdout.trim();
  if (key.length === 0 || key.length > 16_384 || /[\r\n]/.test(key)) throw unavailable();
  return key;
};

const fetchCatalog = async (path: typeof LITELLM_CATALOG_PATHS[number], key: string, signal: AbortSignal, fetcher: CatalogFetch): Promise<unknown> => {
  const response = await fetcher(`${LITELLM_CATALOG_ORIGIN}${path}`, { method: "GET", headers: { Authorization: `Bearer ${key}` }, redirect: "error", signal });
  if (!response.ok || Number(response.headers.get("content-length")) > MAX_BYTES) throw unavailable();
  const reader = response.body?.getReader();
  if (reader === undefined) throw unavailable();
  const chunks: Uint8Array[] = [];
  let size = 0;
  let complete = false;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) { complete = true; break; }
      size += value.byteLength;
      if (size > MAX_BYTES) throw unavailable();
      chunks.push(value);
    }
  } finally {
    if (!complete) await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return JSON.parse(new TextDecoder().decode(bytes)) as unknown;
};

/** A partial metadata response never replaces a previously complete list. */
export const publicLiteLLMModels = (configured: readonly unknown[], inventory: unknown, details: unknown): readonly PublicPiCatalogModel[] => {
  const ids = record(inventory).data;
  const metadata = record(details).data;
  if (!Array.isArray(ids) || !Array.isArray(metadata) || ids.length === 0 || ids.length > MAX_MODELS || metadata.length > MAX_MODELS) throw unavailable();
  const available = new Set<string>();
  for (const raw of ids) {
    const item = record(raw);
    if (!route(item.id) || available.has(item.id)) throw unavailable();
    if (item.mode === undefined || item.mode === "chat") available.add(item.id);
  }
  if (available.size === 0) throw unavailable();
  const info = new Map<string, Record<string, unknown>>();
  for (const raw of metadata) {
    const item = record(raw);
    if (!route(item.model_name)) continue;
    if (info.has(item.model_name)) throw unavailable();
    info.set(item.model_name, record(item.model_info));
  }
  if ([...available].some(id => !info.has(id))) throw unavailable();
  const configuredModels = configured.flatMap(raw => {
    const item = record(raw);
    return route(item.id) ? [item] : [];
  });
  const baseline = new Map(configuredModels.map(item => [item.id as string, item]));
  const rows: PublicPiCatalogModel[] = [];
  for (const id of available) {
    const own = info.get(id)!;
    if (own.mode !== undefined && own.mode !== "chat") throw unavailable();
    const known = baseline.get(id) ?? {};
    const template = templateFor(id, configuredModels);
    if (template === undefined) throw unavailable();
    /* A new successful timestamp must prove today's input AND output price
       for every route; static Pi rates are not evidence of current prices. */
    const input = tokenRate(own.input_cost_per_token);
    const output = tokenRate(own.output_cost_per_token);
    if (input === undefined || output === undefined) throw unavailable();
    const costBasis = record(known.cost ?? template.cost);
    const contextWindow = positive(own.max_input_tokens);
    const maxTokens = positive(own.max_output_tokens);
    if (contextWindow === undefined || maxTokens === undefined || typeof own.supports_reasoning !== "boolean" || typeof own.supports_vision !== "boolean") throw unavailable();
    const reasoning = own.supports_reasoning;
    const images = own.supports_vision;
    rows.push({ id, name: typeof known.name === "string" && known.name.length > 0 && known.name.length <= 200 ? known.name : id,
      reasoning, input: images ? ["text", "image"] : ["text"], contextWindow, maxTokens,
      cost: { input, output, cacheRead: tokenRate(own.cache_read_input_token_cost) ?? publicRate(costBasis.cacheRead) ?? 0,
        cacheWrite: tokenRate(own.cache_creation_input_token_cost) ?? publicRate(costBasis.cacheWrite) ?? 0 } });
  }
  return rows.sort((a, b) => a.id.localeCompare(b.id));
};

const decodeCache = (value: unknown, now: number): AgentModelCatalog => {
  const cache = record(value);
  if (Object.keys(cache).sort().join(",") !== "models,updatedAt,version" || cache.version !== LITELLM_CACHE_VERSION || typeof cache.updatedAt !== "string" || !Array.isArray(cache.models) || cache.models.length === 0 || cache.models.length > MAX_MODELS) throw unavailable();
  const observed = Date.parse(cache.updatedAt);
  if (!Number.isFinite(observed) || new Date(observed).toISOString() !== cache.updatedAt) throw unavailable();
  if (!Number.isFinite(observed) || observed > now + 5 * 60_000) throw unavailable();
  const seen = new Set<string>();
  const rows = cache.models.map((raw): AgentModelCatalogRow => {
    const model = record(raw);
    if (Object.keys(model).sort().join(",") !== "contextWindow,cost,id,input,maxTokens,name,reasoning" || !route(model.id) || typeof model.name !== "string" || model.name.length === 0 || model.name.length > 200 || typeof model.reasoning !== "boolean" || positive(model.contextWindow) === undefined || positive(model.maxTokens) === undefined || !Array.isArray(model.input) || !model.input.includes("text") || model.input.some(kind => kind !== "text" && kind !== "image")) throw unavailable();
    const cost = record(model.cost);
    if (Object.keys(cost).sort().join(",") !== "cacheRead,cacheWrite,input,output" || Object.values(cost).some(value => publicRate(value) === undefined) || seen.has(model.id)) throw unavailable();
    seen.add(model.id);
    return { provider: "litellm", id: model.id, name: model.name,
      contextWindow: model.contextWindow as number, maxTokens: model.maxTokens as number,
      reasoning: model.reasoning as boolean, input: model.input as ("text" | "image")[],
      cost: { input: cost.input as number, output: cost.output as number } };
  });
  return { rows, updatedAt: cache.updatedAt, stale: now - observed >= LITELLM_CATALOG_REFRESH_MS,
    selectable: now - observed <= 2 * LITELLM_CATALOG_REFRESH_MS };
};

/** A failed or interrupted refresh still spends this machine's hourly
 * credential/metadata allowance. The marker is private and contains only a
 * timestamp; it is committed before the credential command can run. */
const decodeAttempt = (value: unknown, now: number): number | undefined => {
  if (value === undefined) return undefined;
  const attempt = record(value);
  if (Object.keys(attempt).sort().join(",") !== "attemptedAt,version" || attempt.version !== 1 || typeof attempt.attemptedAt !== "string") throw unavailable();
  const observed = Date.parse(attempt.attemptedAt);
  if (!Number.isFinite(observed) || new Date(observed).toISOString() !== attempt.attemptedAt || observed > now + 5 * 60_000) throw unavailable();
  return observed;
};

const wait = (ms: number, signal: AbortSignal): Promise<void> => new Promise(resolve => {
  if (signal.aborted) { resolve(); return; }
  const timer = setTimeout(done, ms);
  function done() { clearTimeout(timer); signal.removeEventListener("abort", done); resolve(); }
  signal.addEventListener("abort", done, { once: true });
});

export const createLiteLLMCatalogCache = (options: {
  readonly environment?: NodeJS.ProcessEnv;
  readonly fetcher?: CatalogFetch;
  readonly now?: () => number;
  readonly runCommand?: ManagedCommandRunner["run"];
  readonly wait?: typeof wait;
  /** Test seam for the directory fsync that commits the hourly attempt. */
  readonly syncAttemptDirectory?: typeof syncPrivateDirectory;
  /** Test seam; production always pins the reviewed command above. */
  readonly commandSha256?: string;
} = {}) => {
  const environment = options.environment ?? process.env;
  const now = options.now ?? Date.now;
  const fetcher = options.fetcher ?? fetch;
  const directory = privateDirectory(environment);
  let started = false;

  const read = async ({ signal }: { readonly signal: AbortSignal }): Promise<AgentModelCatalog> => {
    if (signal.aborted) throw unavailable();
    await assertPrivateDirectory(directory, "The model catalog is unavailable; retry shortly.");
    const value = await readPrivateJson(join(directory, CACHE_FILE), { maxBytes: MAX_BYTES, stateError: unavailable().message, shapeError: unavailable().message });
    if (signal.aborted) throw unavailable();
    return decodeCache(value, now());
  };

  const lastAttempt = async (): Promise<number | undefined> => {
    const owned = await ensurePrivateDirectory(directory, unavailable().message);
    const value = await readPrivateJson(join(owned, ATTEMPT_FILE), { maxBytes: 256, stateError: unavailable().message, shapeError: unavailable().message });
    return decodeAttempt(value, now());
  };

  const refresh = async (runner: ManagedCommandRunner, signal: AbortSignal): Promise<void> => {
    const controller = new AbortController();
    const bounded = AbortSignal.any([signal, controller.signal, AbortSignal.timeout(15_000)]);
    try {
      if (bounded.aborted || ["1", "true", "yes"].includes(String(environment.PI_OFFLINE).toLowerCase())) return;
      const previous = await lastAttempt();
      if (previous !== undefined && now() - previous < LITELLM_CATALOG_REFRESH_MS) return;
      /* If a refresh fails or the daemon stops after this write, a new
         activation still waits the remaining hour. Never fetch first. */
      const owned = await assertPrivateDirectory(directory, unavailable().message);
      await writePrivateJson(owned, ATTEMPT_FILE, { version: 1, attemptedAt: new Date(now()).toISOString() });
      await (options.syncAttemptDirectory ?? syncPrivateDirectory)(owned, unavailable().message);
      if (bounded.aborted) return;
      const configured = await configuredProvider(environment);
      const key = await keyFor(configured, runner, bounded, options.commandSha256 ?? LITELLM_KEY_COMMAND_SHA256);
      const results = await Promise.allSettled(LITELLM_CATALOG_PATHS.map(path => fetchCatalog(path, key, bounded, fetcher)));
      if (results.some(result => result.status === "rejected") || bounded.aborted) throw unavailable();
      const inventory = (results[0] as PromiseFulfilledResult<unknown>).value;
      const details = (results[1] as PromiseFulfilledResult<unknown>).value;
      const models = publicLiteLLMModels(configured.models as readonly unknown[], inventory, details);
      if (bounded.aborted) return;
      if (bounded.aborted) return;
      await writePrivateJson(owned, CACHE_FILE, { version: LITELLM_CACHE_VERSION, updatedAt: new Date(now()).toISOString(), models });
    } catch { /* Keep the last complete public cache. No endpoint, command or key enters diagnostics. */ }
    finally { controller.abort(); }
  };

  const watch = (tend: ManagedCommandHost): void => {
    if (started) return;
    started = true;
    void tend.manage(() => {
      const controller = new AbortController();
      const runner = options.runCommand === undefined ? createManagedCommandRunner(tend) : { run: options.runCommand };
      const result = (async () => {
        const previous = await read({ signal: controller.signal }).catch(() => undefined);
        const attempted = await lastAttempt().catch(() => undefined);
        let dueAt = Math.max(previous === undefined ? 0 : Date.parse(previous.updatedAt), attempted ?? 0) + LITELLM_CATALOG_REFRESH_MS;
        while (!controller.signal.aborted) {
          const delay = Math.max(0, dueAt - now());
          if (delay > 0) await (options.wait ?? wait)(delay, controller.signal);
          if (controller.signal.aborted) break;
          await refresh(runner, controller.signal);
          dueAt = now() + LITELLM_CATALOG_REFRESH_MS;
        }
      })();
      return { result, teardown: () => controller.abort() };
    }).catch(() => { /* A retired activation has no catalog watcher. */ });
  };
  return { read, refresh, watch };
};

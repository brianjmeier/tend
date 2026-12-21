import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { guidance, shipped } from "../guidance";
import type { Io, Ran } from "./cut";

const registry = await shipped();
const releasedCache = new Map<string, string>();
const releasedFor = (version: string): string => {
  let cached = releasedCache.get(version);
  if (cached === undefined) {
    cached = guidance(registry, ["released", version]) + "\n";
    releasedCache.set(version, cached);
  }
  return cached;
};
let baseTemplate: { readonly dir: string; readonly published: string } | null =
  null;
const ensureBaseTemplate = (): {
  readonly dir: string;
  readonly published: string;
} => {
  if (baseTemplate !== null) return baseTemplate;
  const dir = mkdtempSync(join(tmpdir(), "tend-cut-base-"));
  process.once("exit", () => rmSync(dir, { recursive: true, force: true }));
  const cwd = join(dir, "work");
  const origin = join(dir, "origin.git");
  const git = (...args: string[]) => {
    const result = Bun.spawnSync(["git", ...args], {
      cwd,
      env: {
        PATH: process.env.PATH,
        HOME: dir,
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_ALLOW_PROTOCOL: "file",
      },
    });
    if (result.exitCode !== 0) throw new Error(result.stderr.toString());
    return result.stdout.toString().trim();
  };
  mkdirSync(cwd);
  git("init", "-q", "-b", "main");
  git("init", "-q", "--bare", "-b", "main", origin);
  git("remote", "add", "origin", "../origin.git");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.invalid");
  for (const [path, text] of Object.entries(pins)) {
    mkdirSync(dirname(join(cwd, path)), { recursive: true });
    writeFileSync(join(cwd, path), text("0.0.11"));
  }
  mkdirSync(dirname(join(cwd, released)), { recursive: true });
  writeFileSync(join(cwd, released), releasedFor("0.0.11"));
  git("add", ".");
  git("commit", "--allow-empty", "-qm", "Published");
  const published = git("rev-parse", "HEAD");
  git("tag", "v0.0.11");
  git("tag", "local/v0.0.40");
  baseTemplate = { dir, published };
  return baseTemplate;
};
const ok = (stdout: string): Ran => ({ code: 0, stdout, stderr: "" });
const refused = (stderr: string): Ran => ({ code: 1, stdout: "", stderr });
const json = (body: unknown) => ok(JSON.stringify(body));
export const pins = {
  "packages/world/src/install.ts": (v: string) =>
    `export const VERSION_PIN = "${v}"\n`,
  "native/shell/Cargo.toml": (v: string) =>
    `[package]\nname = "tend-window"\nversion = "${v}"\n`,
  "native/shell/Cargo.lock": (v: string) =>
    `[[package]]\nname = "tend-window"\nversion = "${v}"\n`,
};
export const released = "apps/daemon/src/launched-with/released.json";
export const pr = "https://github.com/owner/tend/pull/42";
export const release = "https://github.com/owner/tend/releases/tag/v0.0.12";
export const runUrl = (id: string) =>
  `https://github.com/owner/tend/actions/runs/${id}`;
export const minute = 60_000;
export type Scenario =
  | "ordinary"
  | "unchanged"
  | "publishing"
  | "spent"
  | "untagged"
  | "tried"
  | "stale"
  | "queued"
  | "ci failed"
  | "ci pending"
  | "not mergeable"
  | "missing merge"
  | "desktop failed"
  | "desktop failed early"
  | "flaky in progress"
  | "flaky"
  | "still flaky"
  | "tooling changed"
  | "tag rejected"
  | "publish failed"
  | "dispatch refused"
  | "retry refused"
  | "other tag"
  | "publish pending";

const github = (
  scenario: Scenario,
  minutes: number,
  [resource, action, id, ...args]: string[],
): Ran => {
  if (resource === "release" && action === "view")
    return ok(id === "v0.0.12" ? release : "v0.0.11");
  if (resource === "pr" && action === "create") return ok(pr);
  if (resource === "run" && action === "cancel") {
    return id ? ok("") : refused("Missing run ID");
  }
  if (resource === "run" && action === "rerun") {
    if (
      id !== (scenario === "publish failed" ? "222" : "111") ||
      !args.includes("--failed")
    )
      return refused("Only retry this run's failed jobs");
    return scenario === "retry refused"
      ? refused("Retry not permitted")
      : ok("");
  }
  if (resource === "run" && action === "list") {
    if (args.includes("workflow_run")) {
      const status = scenario === "publishing" ? "in_progress" : "completed";
      const older = {
        databaseId: 999,
        url: runUrl("999"),
        displayTitle: "v0.0.11",
        status,
      };
      const current = {
        databaseId: 222,
        url: runUrl("222"),
        displayTitle: "v0.0.12",
        status,
      };
      return json(scenario === "other tag" ? [older] : [current, older]);
    }
    if (scenario === "queued" && minutes < 2) return json([]);
    const databaseId = args.includes("pull_request") ? 333 : 111;
    return json([{ databaseId, url: runUrl(String(databaseId)) }]);
  }
  if (resource !== "run" || action !== "view" || !id)
    throw new Error(`Unknown GitHub operation: ${resource} ${action}`);
  const url = runUrl(id);
  const failed = (attempt: number, ...names: string[]) =>
    json({
      attempt,
      status: "completed",
      conclusion: "failure",
      url,
      jobs: names.map((name) => ({
        name,
        conclusion: "failure",
        url: `${url}/job/${name.length}`,
      })),
    });
  const pending = json({
    attempt: 1,
    status: "in_progress",
    conclusion: "",
    url,
    jobs: [],
  });
  const phone = "iPhone · in-place upgrade";
  if (id === "333") {
    if (scenario === "ci failed") return failed(1, "Suite");
    if (scenario === "ci pending" || (scenario === "queued" && minutes < 3))
      return pending;
  }
  if (id === "111") {
    if (scenario === "desktop failed")
      return failed(
        1,
        "Desktop · fedora-43 · linux-x64",
        phone,
        "Upgrade gate",
      );
    if (scenario === "desktop failed early")
      return json({
        attempt: 1,
        status: "in_progress",
        conclusion: "",
        url,
        jobs: [
          {
            name: "Desktop and linked upgrade · macos-arm64",
            conclusion: "failure",
            url: `${url}/job/mac`,
          },
          {
            name: "iPad · in-place upgrade",
            conclusion: "",
            url: `${url}/job/ipad`,
          },
        ],
      });
    if (scenario === "flaky in progress") {
      const running = (attempt: number, ...failures: string[]) =>
        json({
          attempt,
          status: "in_progress",
          conclusion: "",
          url,
          jobs: failures.map((name) => ({
            name,
            conclusion: "failure",
            url: `${url}/job/${name.length}`,
          })),
        });
      if (minutes === 0) return running(1, phone);
      if (minutes < 1) return failed(1, phone, "Upgrade gate");
      if (minutes === 1) return running(2, "Upgrade gate");
      if (minutes < 2) return failed(2, phone, "Upgrade gate");
      if (minutes === 2) return running(3, phone, "Upgrade gate");
    }
    if (
      scenario === "retry refused" ||
      scenario === "still flaky" ||
      (scenario === "flaky" && minutes < 2)
    )
      return failed(Math.floor(minutes) + 1, phone, "Upgrade gate");
  }
  if (id === "222") {
    if (scenario === "publish pending") return pending;
    if (scenario === "publish failed")
      return minutes === 0 ? failed(1, phone) : failed(2, "Sign desktop");
  }
  return json({
    attempt:
      id === "111" && (scenario === "flaky" || scenario === "flaky in progress")
        ? 3
        : 1,
    status: "completed",
    conclusion: "success",
    jobs: [],
    url,
  });
};

const MAX_CONCURRENT_GIT = 6;
let activeGit = 0;
const gitWaiters: (() => void)[] = [];
const withGitSlot = async <T>(run: () => Promise<T>): Promise<T> => {
  if (activeGit >= MAX_CONCURRENT_GIT) {
    await new Promise<void>((resolve) => gitWaiters.push(resolve));
  }
  activeGit += 1;
  try {
    return await run();
  } finally {
    activeGit -= 1;
    gitWaiters.shift()?.();
  }
};

export const checkout = async (scenario: Scenario) => {
  const root = mkdtempSync(join(tmpdir(), "tend-cut-"));
  const clean = () => rmSync(root, { recursive: true, force: true });
  const cwd = join(root, "work");
  const origin = join(root, "origin.git");
  const gitEnv = {
    PATH: process.env.PATH,
    HOME: root,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_ALLOW_PROTOCOL: "file",
  };
  const runAsync = async (args: readonly string[]): Promise<Ran> =>
    withGitSlot(async () => {
      const child = Bun.spawn(["git", ...args], {
        cwd,
        env: gitEnv,
        stdin: "ignore",
        stdout: "pipe",
        stderr: "pipe",
      });
      const [stdout, stderr, code] = await Promise.all([
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
        child.exited,
      ]);
      return { code, stdout, stderr };
    });
  const runSync = (args: readonly string[]): Ran => {
    const result = Bun.spawnSync(["git", ...args], { cwd, env: gitEnv });
    if (result.exitCode === null)
      throw new Error(`git ended without an exit code: ${result.signalCode}`);
    return {
      code: result.exitCode,
      stdout: result.stdout.toString(),
      stderr: result.stderr.toString(),
    };
  };
  const git = async (...args: string[]) => {
    const result = await runAsync(args);
    if (result.code !== 0) throw new Error(result.stderr);
    return result.stdout.trim();
  };
  const remote = (...args: string[]) => {
    const result = runSync(["--git-dir", origin, ...args]);
    if (result.code !== 0) throw new Error(result.stderr);
    return result.stdout.trim();
  };
  const remoteAsync = (...args: string[]) => git("--git-dir", origin, ...args);
  const files = {
    read: (path: string) => readFileSync(join(cwd, path), "utf8"),
    write: (path: string, text: string) => {
      mkdirSync(dirname(join(cwd, path)), { recursive: true });
      writeFileSync(join(cwd, path), text);
    },
  };
  try {
    const base = ensureBaseTemplate();
    cpSync(base.dir, root, { recursive: true });
    const commit = async (title: string) => {
      await git("add", ".");
      await git("commit", "--allow-empty", "-qm", title);
      return git("rev-parse", "HEAD");
    };
    const pin = (version: string) => {
      for (const [path, text] of Object.entries(pins))
        files.write(path, text(version));
      files.write(released, releasedFor(version));
    };
    const published = base.published;
    if (scenario === "spent" || scenario === "untagged") pin("0.0.12");
    const main =
      scenario === "unchanged" ? published : await commit("New work");
    if (scenario === "spent") await git("tag", "v0.0.12");
    await git("push", "--tags", "origin", "main");
    const branch = "codex/public/release-0.0.12";
    if (scenario === "stale") await git("checkout", "--detach", published);
    pin("0.0.12");
    const landed = await commit("Release");
    if (scenario === "tried" || scenario === "stale")
      await git("push", "origin", `HEAD:refs/heads/${branch}`);
    const head = await commit("Candidate");
    const later = async () => {
      await git("checkout", "--detach", landed);
      if (scenario === "tooling changed")
        files.write(".github/workflows/update.yml", "name: Changed\n");
      const tip = await commit("Later work");
      if (scenario === "tag rejected")
        await remoteAsync("config", "receive.hideRefs", "refs/tags/v0.0.12");
      return tip;
    };
    const tip = await later();
    await git("checkout", "--detach", main);
    const rehearsal = "codex/public/rehearse-0.0.12";
    const cancelled: string[] = [];
    const onGitHub = async (args: string[]): Promise<Ran> => {
      const [resource, action, target] = args;
      if (resource === "run" && action === "cancel" && target)
        cancelled.push(target);
      const field = (name: string) =>
        args.includes(name) ? args[args.indexOf(name) + 1] : undefined;
      const candidate = async () =>
        (await remoteAsync("branch", "--list", branch))
          ? remoteAsync("rev-parse", branch)
          : head;
      if (resource === "pr" && action === "merge") {
        if (
          target !== pr ||
          field("--match-head-commit") !== (await candidate()) ||
          !args.includes("--rebase")
        )
          return refused("Wrong pull request, head or merge mode");
        if (scenario === "not mergeable")
          return refused("GraphQL: not mergeable");
        return runAsync(["push", "origin", `${tip}:refs/heads/main`]);
      }
      if (resource === "pr" && action === "view") {
        if (target !== pr || (await remoteAsync("rev-parse", "main")) !== tip)
          return refused("Not merged");
        return scenario === "missing merge" ? refused("HTTP 502") : ok(landed);
      }
      if (resource === "workflow" && action === "run") {
        if (
          target !== "update.yml" ||
          field("--ref") !== rehearsal ||
          (await remoteAsync("rev-parse", rehearsal)) !== landed
        )
          return refused("Wrong rehearsal target");
        return scenario === "dispatch refused"
          ? refused("Dispatch not permitted")
          : ok("");
      }
      if (
        resource === "run" &&
        action === "list" &&
        field("--event") !== "workflow_run"
      ) {
        const ci = field("--event") === "pull_request";
        if (
          field("--workflow") !== (ci ? "ci.yml" : "update.yml") ||
          field("--commit") !== (ci ? await candidate() : landed)
        )
          return refused("Wrong workflow or commit");
        if (
          !ci &&
          (field("--event") !== "workflow_dispatch" ||
            field("--branch") !== rehearsal)
        )
          return refused("Wrong rehearsal run");
      }
      return github(scenario, now / minute, args);
    };
    const summaries: string[] = [];
    const outputs: Record<string, string> = {};
    let now = 0;
    const io: Io = {
      files,
      run: async ([program, ...args]) => {
        if (program === "git") return runAsync(args);
        if (program === "gh") return onGitHub(args);
        if (program === "bun" && args[0] === "tooling/guidance.ts") {
          if (args[1] === "released" && args[2] !== undefined)
            return ok(releasedFor(args[2]));
          return ok(guidance(registry, args.slice(1)) + "\n");
        }
        throw new Error(`Unexpected program ${program}`);
      },
      clock: {
        now: () => now,
        pause: async (ms) => {
          now += ms;
        },
      },
      report: {
        summary: (line) => summaries.push(line),
        output: (key, value) => {
          outputs[key] = value;
        },
      },
    };
    const cut = { version: "0.0.12", branch, main, head, pr };
    return {
      io,
      cut,
      tip,
      landed,
      outputs,
      remote,
      cancelled: () => [...cancelled],
      elapsed: () => now,
      summary: () => summaries.join("\n"),
      [Symbol.dispose]: clean,
    };
  } catch (error) {
    clean();
    throw error;
  }
};

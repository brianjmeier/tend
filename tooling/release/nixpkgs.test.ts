import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmod, cp, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { z } from "zod";

const root = resolve(import.meta.dir, "../..");
const PACKAGE = "pkgs/by-name/te/tend";
const { version } = z
  .looseObject({ version: z.string() })
  .parse(await Bun.file(`${root}/nix/release.json`).json());

let at = "";
let env: Record<string, string> = {};

const run = async (argv: string[], cwd = at) => {
  const child = Bun.spawn(argv, { cwd, env, stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { stdout: stdout.trim(), stderr, code };
};
const git = async (...args: string[]) => {
  const done = await run(["git", ...args]);
  if (done.code !== 0) throw new Error(done.stderr);
  return done.stdout;
};
const script = (from = root) => `${from}/tooling/release/nixpkgs.ts`;
const nixpkgs = (does: "prepare" | "submit", from = root) =>
  run([process.execPath, script(from), does]);
const stub = async (name: string, body: string) => {
  await Bun.write(`${at}/bin/${name}`, `#!/bin/bash\n${body}\n`);
  await chmod(`${at}/bin/${name}`, 0o755);
};
const upstreamHas = async (files: Record<string, string>) => {
  for (const [path, text] of Object.entries(files))
    await Bun.write(`${at}/seed/${path}`, text);
  await git("-C", "seed", "add", ".");
  await git("-C", "seed", "commit", "-qm", "upstream");
  await git("-C", "seed", "push", "-q", "../NixOS/nixpkgs", "HEAD:master");
  await git("-C", "seed", "push", "-q", "../sam/nixpkgs", "HEAD:master");
};
const packagedAt = (was: string) => ({
  [`${PACKAGE}/package.nix`]: "reviewed upstream",
  [`${PACKAGE}/release.json`]: JSON.stringify({ version: was }),
});
const forkShows = (what: string) => git("-C", "sam/nixpkgs", "show", what);
const asked = async () =>
  (await Bun.file(`${at}/gh.log`).exists())
    ? await Bun.file(`${at}/gh.log`).text()
    : "";

beforeEach(async () => {
  at = await mkdtemp(join(tmpdir(), "tend-nixpkgs-"));
  env = {
    PATH: `${at}/bin:${process.env["PATH"]}`,
    HOME: at,
    RUNNER_TEMP: at,
    OUT: `${at}/out`,
    GH_TOKEN: "made-up",
    FORK: "sam/nixpkgs",
    RUN_URL: "https://example.test/run",
    GIT_CONFIG_NOSYSTEM: "1",
  };
  await mkdir(`${at}/bin`);
  await Bun.write(
    `${at}/.gitconfig`,
    `[user]\nname = Sam\nemail = sam@example.test\n[url "${at}/"]\ninsteadOf = https://github.com/\n`,
  );
  await stub("nix-build", "exit 0");
  await stub("gh", `echo "$*" >>"${at}/gh.log"`);
  await git("init", "-q", "--bare", "NixOS/nixpkgs");
  await git("init", "-q", "--bare", "sam/nixpkgs");
  await git("init", "-q", "-b", "master", "seed");
  await upstreamHas({
    "maintainers/maintainer-list.nix":
      '{\n  brianhicks = {\n    name = "B";\n  };\n  brianmay = {\n    name = "M";\n  };\n}\n',
  });
});
afterEach(() => rm(at, { recursive: true, force: true }));

describe("submitting a release to nixpkgs", () => {
  test("a package nixpkgs lacks goes to the fork as two commits, and its author opens the pull request", async () => {
    expect((await nixpkgs("prepare")).code).toBe(0);
    const submitted = await nixpkgs("submit");
    expect(submitted.code).toBe(0);
    expect(submitted.stdout).toContain(
      "compare/master...sam:tend-init?expand=1",
    );
    expect(await forkShows("tend-init:maintainers/maintainer-list.nix")).toBe(
      '{\n  brianhicks = {\n    name = "B";\n  };\n  brianjmeier = {\n    name = "Brian Meier";\n    github = "brianjmeier";\n    githubId = 129860790;\n  };\n  brianmay = {\n    name = "M";\n  };\n}',
    );
    expect(
      await git("-C", "sam/nixpkgs", "log", "-2", "--format=%s", "tend-init"),
    ).toBe(`tend: init at ${version}\nmaintainers: add brianjmeier`);
    expect(await forkShows(`tend-init:${PACKAGE}/package.nix`)).toContain(
      'pname = "tend"',
    );
    expect(await asked()).not.toContain("pr create");
  });

  test("a first submission already on the fork is never overwritten", async () => {
    await nixpkgs("prepare");
    await nixpkgs("submit");
    const before = await git("-C", "sam/nixpkgs", "rev-parse", "tend-init");
    expect((await nixpkgs("prepare")).stdout).toBe(
      "The first submission is already on https://github.com/sam/nixpkgs as tend-init.",
    );
    expect((await nixpkgs("submit")).stderr).toContain(
      "there is nothing to submit",
    );
    expect(await git("-C", "sam/nixpkgs", "rev-parse", "tend-init")).toBe(
      before,
    );
  });

  test("a later release changes only release.json and opens a pull request", async () => {
    await upstreamHas(packagedAt("0.0.1"));
    expect((await nixpkgs("prepare")).code).toBe(0);
    expect((await nixpkgs("submit")).code).toBe(0);
    expect(
      await git(
        "-C",
        "sam/nixpkgs",
        "show",
        "--format=%s",
        "--name-only",
        "tend-update",
      ),
    ).toBe(`tend: 0.0.1 -> ${version}\n\n${PACKAGE}/release.json`);
    expect(await asked()).toContain(
      `pr create --repo NixOS/nixpkgs --base master --head sam:tend-update --title tend: 0.0.1 -> ${version}`,
    );
  });

  test("the pull request names the release that was prepared, not the one main still holds", async () => {
    const ahead = `${at}/ahead`;
    await cp(`${root}/nix`, `${ahead}/nix`, { recursive: true });
    await cp(`${root}/tooling/release`, `${ahead}/tooling/release`, {
      recursive: true,
    });
    await Bun.write(
      `${ahead}/nix/release.json`,
      JSON.stringify({ version: "99.0.0" }),
    );
    await upstreamHas(packagedAt("0.0.1"));
    expect((await nixpkgs("prepare", ahead)).code).toBe(0);
    expect((await nixpkgs("submit")).code).toBe(0);
    expect(await asked()).toContain("--title tend: 0.0.1 -> 99.0.0");
    expect(await asked()).toContain("/releases/tag/v99.0.0\n");
  });

  test("an update still open is replaced by the newer one", async () => {
    await stub(
      "gh",
      `echo "$*" >>"${at}/gh.log"; if [[ "$1 $2" == "pr list" ]]; then echo 41; fi`,
    );
    await upstreamHas(packagedAt("0.0.1"));
    await nixpkgs("prepare");
    await nixpkgs("submit");
    await upstreamHas(packagedAt("0.0.2"));
    await nixpkgs("prepare");
    expect((await nixpkgs("submit")).code).toBe(0);
    expect(
      await git("-C", "sam/nixpkgs", "log", "-1", "--format=%s", "tend-update"),
    ).toBe(`tend: 0.0.2 -> ${version}`);
    expect(await asked()).toContain("pr edit 41 --repo NixOS/nixpkgs");
    expect(await asked()).not.toContain("pr create");
  });

  test("a version nixpkgs already has, or a newer one, is not submitted", async () => {
    for (const was of [version, "999.0.0", `${version}-unstable-2026`]) {
      await upstreamHas(packagedAt(was));
      expect((await nixpkgs("prepare")).code).toBe(0);
      expect((await Bun.file(`${at}/out/kind`).text()).trim()).toBe("none");
      expect((await nixpkgs("submit")).code).toBe(2);
    }
  });

  test("a change that does not build in nixpkgs stops the submission", async () => {
    await stub("nix-build", "exit 1");
    expect((await nixpkgs("prepare")).code).not.toBe(0);
  });

  test("a maintainer list with no place for the entry, or a fork that cannot be read, is refused", async () => {
    await rm(`${at}/sam`, { recursive: true });
    const unread = await nixpkgs("prepare");
    expect([unread.code, unread.stderr]).toEqual([
      2,
      expect.stringContaining(
        "https://github.com/sam/nixpkgs cannot be read. Fork NixOS/nixpkgs there first",
      ),
    ]);
    await git("init", "-q", "--bare", "sam/nixpkgs");
    await upstreamHas({
      "maintainers/maintainer-list.nix":
        '{\n  adam = {\n    name = "A";\n  };\n}\n',
    });
    const placeless = await nixpkgs("prepare");
    expect([placeless.code, placeless.stderr]).toEqual([
      2,
      expect.stringContaining("no place for brianjmeier"),
    ]);
  });

  test("a maintainer nixpkgs already lists is not added twice", async () => {
    await upstreamHas({
      "maintainers/maintainer-list.nix":
        '{\n  brianjmeier = {\n    name = "B";\n  };\n  zed = {\n  };\n}\n',
    });
    expect((await nixpkgs("prepare")).code).toBe(0);
    const patch = await Bun.file(`${at}/out/nixpkgs.patch`).text();
    expect(patch).toContain(`tend: init at ${version}`);
    expect(patch).not.toContain("maintainer-list.nix");
  });

  test("a patch that no longer applies asks GitHub for nothing", async () => {
    await upstreamHas(packagedAt("0.0.1"));
    await nixpkgs("prepare");
    await upstreamHas(packagedAt("0.0.2"));
    expect((await nixpkgs("submit")).code).not.toBe(0);
    expect(await asked()).toBe("");
  });

  test("a push the fork refuses asks GitHub for no pull request", async () => {
    await upstreamHas(packagedAt("0.0.1"));
    await nixpkgs("prepare");
    await Bun.write(
      `${at}/sam/nixpkgs/hooks/pre-receive`,
      "#!/bin/bash\nexit 1\n",
    );
    await chmod(`${at}/sam/nixpkgs/hooks/pre-receive`, 0o755);
    expect((await nixpkgs("submit")).code).not.toBe(0);
    expect(await asked()).not.toContain("pr ");
  });

  test("it is refused without its inputs or with a verb it does not know", async () => {
    const all = env;
    expect((await run([process.execPath, script(), "publish"])).code).toBe(2);
    expect((await run([process.execPath, script()])).code).toBe(2);
    for (const name of ["OUT", "FORK"]) {
      env = { ...all, [name]: "" };
      expect((await nixpkgs("prepare")).code).not.toBe(0);
    }
    env = all;
    await upstreamHas(packagedAt("0.0.1"));
    await nixpkgs("prepare");
    for (const name of ["GH_TOKEN", "RUN_URL"]) {
      env = { ...all, [name]: "" };
      expect((await nixpkgs("submit")).code).not.toBe(0);
    }
    expect(await asked()).toBe("");
  });
});

test("only the job a person approves holds the nixpkgs token, and only a published release starts it", async () => {
  const job = z.looseObject({
    if: z.string().optional(),
    environment: z.string().optional(),
    needs: z.array(z.string()).optional(),
  });
  const { jobs } = z
    .looseObject({ jobs: z.record(z.string(), job) })
    .parse(
      Bun.YAML.parse(
        await Bun.file(`${root}/.github/workflows/nix.yml`).text(),
      ),
    );
  const holders = Object.entries(jobs).filter(([, one]) =>
    JSON.stringify(one).includes("secrets.NIXPKGS_TOKEN"),
  );
  expect(holders.map(([name, one]) => [name, one.environment])).toEqual([
    ["submit", "nixpkgs"],
  ]);
  expect(jobs["submit"]?.needs).toEqual(["prepare"]);
  expect(jobs["prepare"]?.needs).toEqual(["release", "build"]);
  for (const words of [
    "github.event.workflow_run.event == 'workflow_dispatch'",
    "github.event.workflow_run.conclusion == 'success'",
    "github.event.workflow_run.head_repository.full_name == github.repository",
  ])
    expect(jobs["release"]?.if).toContain(words);
  for (const name of ["flake", "prepare", "submit"])
    expect(jobs[name]?.if).toContain("github.event_name != 'pull_request'");
});

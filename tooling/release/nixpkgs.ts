import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";

import { CommandFailed, needed, Refused, runCheck } from "./gate";
import { run, runInto, textOf } from "./program";

/** Prepare a release as a change to nixpkgs, then submit it from the fork once a person approved it. */

const USAGE =
  "usage: bun tooling/release/nixpkgs.ts prepare|submit (env OUT, FORK; submit also GH_TOKEN, RUN_URL)";
const NIX = resolve(import.meta.dir, "../../nix");
const PACKAGE = "pkgs/by-name/te/tend";
const MAINTAINERS = "maintainers/maintainer-list.nix";
const MAINTAINER = "brianjmeier";
const UPSTREAM = "https://github.com/NixOS/nixpkgs";
const RELEASES = "https://github.com/brianjmeier/tend/releases/tag";

type Place = { readonly out: string; readonly fork: string };

const remoteOf = (fork: string) => `https://github.com/${fork}`;
const ownerOf = (fork: string) => fork.split("/")[0]!;

/** The commit a branch of the fork is at, or nothing. */
const forkHead = async (fork: string, branch: string): Promise<string> =>
  (
    await textOf([
      ...["git", "ls-remote", remoteOf(fork), `refs/heads/${branch}`],
    ])
  ).split("\t")[0]!;

/** Work from here on inside a fresh clone of nixpkgs. */
const enterClone = async (): Promise<void> => {
  const work = mkdtempSync(
    join(process.env["RUNNER_TEMP"] || "/tmp", "nixpkgs."),
  );
  await run([
    ...["git", "clone", "--quiet", "--depth", "1", "--branch", "master"],
    ...[UPSTREAM, work],
  ]);
  process.chdir(work);
  await run(["git", "config", "user.name", "Brian Meier"]);
  await run([
    ...["git", "config", "user.email"],
    "129860790+brianjmeier@users.noreply.github.com",
  ]);
};

const versionIn = (path: string): string => {
  const { version } = JSON.parse(readFileSync(path, "utf8"));
  if (typeof version !== "string") throw new Error(`${path} names no version`);
  return version;
};

const addMaintainer = async (): Promise<void> => {
  const lines = readFileSync(MAINTAINERS, "utf8").split("\n");
  if (lines.includes(`  ${MAINTAINER} = {`)) return;
  const place = lines.findIndex((line) => {
    const name = /^  ([a-zA-Z_][a-zA-Z0-9_-]*) = \{$/.exec(line)?.[1];
    return name !== undefined && name.toLowerCase() > MAINTAINER;
  });
  if (place < 0)
    throw new Refused(`no place for ${MAINTAINER} in ${MAINTAINERS}`);
  const entry = readFileSync(join(NIX, "maintainer.nix"), "utf8")
    .trimEnd()
    .replace(/^\{/, `${MAINTAINER} = {`)
    .replace(/\}$/, "};")
    .split("\n")
    .map((line) => `  ${line}`);
  writeFileSync(
    MAINTAINERS,
    [...lines.slice(0, place), ...entry, ...lines.slice(place)].join("\n"),
  );
  await run([
    ...["git", "commit", "--quiet", "-m", `maintainers: add ${MAINTAINER}`],
    ...["--", MAINTAINERS],
  ]);
};

const prepare = async ({ out, fork }: Place): Promise<void> => {
  await enterClone();
  const version = versionIn(join(NIX, "release.json"));
  const base = await textOf(["git", "rev-parse", "HEAD"]);
  mkdirSync(out, { recursive: true });
  const decide = (kind: "init" | "update" | "none") =>
    writeFileSync(join(out, "kind"), `${kind}\n`);
  const packaged = join(PACKAGE, "release.json");
  if (existsSync(packaged)) {
    const was = versionIn(packaged);
    // nixpkgs may hold a version that is not semver, such as 0.0.1-unstable-2026-01-01.
    const sorted = await textOf(["sort", "-V"], {
      input: `${was}\n${version}\n`,
    });
    if (sorted.split("\n").at(-1) === was) {
      decide("none");
      console.log(`nixpkgs already has Tend ${was}.`);
      return;
    }
    copyFileSync(join(NIX, "release.json"), packaged);
    await run([
      ...["git", "commit", "--quiet", "-m", `tend: ${was} -> ${version}`],
      ...["--", PACKAGE],
    ]);
    decide("update");
  } else {
    const submitted = await forkHead(fork, "tend-init").catch(
      (error: unknown) => {
        if (!(error instanceof CommandFailed)) throw error;
        throw new Refused(
          `${remoteOf(fork)} cannot be read. Fork NixOS/nixpkgs there first`,
        );
      },
    );
    if (submitted !== "") {
      decide("none");
      console.log(
        `The first submission is already on ${remoteOf(fork)} as tend-init.`,
      );
      return;
    }
    await addMaintainer();
    mkdirSync(PACKAGE, { recursive: true });
    for (const name of ["package.nix", "release.json", "update.sh"])
      copyFileSync(join(NIX, name), join(PACKAGE, name));
    await run(["git", "add", PACKAGE]);
    await run([
      ...["git", "commit", "--quiet", "-m", `tend: init at ${version}`],
      ...["-m", "Assisted-by: Claude Code (Claude Opus 5.6)"],
    ]);
    decide("init");
  }
  await runInto(join(out, "nixpkgs.patch"), [
    ...["git", "format-patch", "--quiet", "--stdout", base],
  ]);
  await run(["nix-build", "--no-out-link", "-A", "tend"]);
};

const submit = async ({ out, fork }: Place): Promise<void> => {
  needed("GH_TOKEN");
  const prepared = needed("RUN_URL");
  const kind = readFileSync(join(out, "kind"), "utf8").trimEnd();
  if (kind !== "init" && kind !== "update")
    throw new Refused("there is nothing to submit");
  const branch = `tend-${kind}`;
  const remote = remoteOf(fork);
  const head = `${ownerOf(fork)}:${branch}`;
  await enterClone();
  await run(["git", "am", "--quiet", join(out, "nixpkgs.patch")]);
  await run(["gh", "auth", "setup-git"]);
  await run(["gh", "repo", "sync", fork, "--branch", "master"]);
  if (kind === "init") {
    await run(["git", "push", "--quiet", remote, `HEAD:refs/heads/${branch}`]);
    // nixpkgs asks for a new package's description in its author's own words.
    console.log(
      `Describe and open the first pull request: https://github.com/NixOS/nixpkgs/compare/master...${head}?expand=1`,
    );
    return;
  }
  const held = await forkHead(fork, branch);
  await run([
    ...["git", "push", "--quiet"],
    `--force-with-lease=refs/heads/${branch}:${held}`,
    ...[remote, `HEAD:refs/heads/${branch}`],
  ]);
  const title = await textOf(["git", "log", "-1", "--format=%s"]);
  const version = title.split(" ").at(-1)!;
  const body = `Changelog: ${RELEASES}/v${version}\n\nPrepared by: ${prepared}`;
  const words = ["--title", title, "--body", body];
  const open = await textOf([
    ...["gh", "pr", "list", "--repo", "NixOS/nixpkgs", "--head", branch],
    ...["--author", ownerOf(fork), "--state", "open"],
    ...["--json", "number", "--jq", ".[0].number // empty"],
  ]);
  await run(
    open === ""
      ? [
          ...["gh", "pr", "create", "--repo", "NixOS/nixpkgs"],
          ...["--base", "master", "--head", head, ...words],
        ]
      : ["gh", "pr", "edit", open, "--repo", "NixOS/nixpkgs", ...words],
  );
};

if (import.meta.main)
  await runCheck("nixpkgs", async () => {
    const [verb, ...rest] = process.argv.slice(2);
    if ((verb !== "prepare" && verb !== "submit") || rest.length > 0)
      throw new Refused(USAGE);
    const place = { out: needed("OUT"), fork: needed("FORK") };
    process.env["GIT_TERMINAL_PROMPT"] = "0";
    await (verb === "prepare" ? prepare(place) : submit(place));
  });

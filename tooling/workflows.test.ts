import { expect, test } from "bun:test";
import { resolve } from "node:path";

import { workflowNamed, workflowNames } from "./workflow-files";

/** What holds for every workflow, whatever it is for. */

const workflows = await Promise.all(
  workflowNames.map(async (file) => ({
    ...(await workflowNamed(file)),
    file,
  })),
);
const jobs = workflows.flatMap(({ file, jobs }) =>
  Object.entries(jobs).map(([id, job]) => ({ at: `${file} ${id}`, ...job })),
);
const MISE = await Bun.file(resolve(import.meta.dir, "../mise.toml")).text();

test("every action is pinned by its full commit", () => {
  const used = jobs.flatMap(({ at, uses, steps }) =>
    [uses, ...steps.map((step) => step.uses)].flatMap((one) =>
      one === undefined || one.startsWith("./") ? [] : [`${at}: ${one}`],
    ),
  );
  expect(used.length).toBeGreaterThan(0);
  expect(used.filter((one) => !/@[a-f0-9]{40}$/.test(one))).toEqual([]);
});

test("every job that runs Bun sets it up first, and Bun and Rust are the versions mise.toml names", () => {
  const bun = /^bun = "([^"]+)"/m.exec(MISE)![1]!;
  const rust = /^rust = \{ version = "([^"]+)"/m.exec(MISE)![1]!;
  const wrong = jobs.flatMap(({ at, steps }) => {
    const runs = steps.findIndex((one) =>
      /(^|[\s(])bunx? /.test(one.run ?? ""),
    );
    const setup = steps.findIndex((one) =>
      one.uses?.startsWith("oven-sh/setup-bun@"),
    );
    const others = [
      ...steps
        .slice(setup, setup + 1)
        .map((one) => ["Bun", one.with?.["bun-version"], bun]),
      ...steps.flatMap((one) =>
        [...(one.run ?? "").matchAll(/rustup default (\S+)/g)].map(
          ([, version]) => ["Rust", version, rust],
        ),
      ),
    ].filter(([, version, pinned]) => version !== pinned);
    return [
      ...(runs >= 0 && (setup < 0 || setup > runs)
        ? [`${at} runs Bun before setting it up`]
        : []),
      ...others.map(([what, version]) => `${at} sets up ${what} ${version}`),
    ];
  });
  expect(wrong).toEqual([]);
});

test("only the jobs named here may write, and only release.yml and the flake keep git's credentials", () => {
  const writes = (permissions: unknown) =>
    JSON.stringify(permissions ?? {}).includes("write");
  expect(
    workflows.filter((one) => writes(one.permissions)).map((one) => one.file),
  ).toEqual([]);
  expect(
    jobs.filter((one) => writes(one.permissions)).map((one) => one.at),
  ).toEqual(["closed-branch delete", "format format", "runtime-images image"]);
  expect(
    jobs
      .filter(({ steps }) =>
        steps.some(
          (step) =>
            step.uses?.startsWith("actions/checkout@") &&
            step.with?.["persist-credentials"] !== false,
        ),
      )
      .map((one) => one.at),
  ).toEqual(["nix flake", "release release", "release next"]);
});

test("no secret is handed on unnamed, and only closed-branch.yml, which runs none of a fork's code, starts beside a fork with rights", () => {
  const naming = (words: string) =>
    workflows.filter(({ text }) => text.includes(words)).map((one) => one.file);
  expect(naming("secrets: inherit")).toEqual([]);
  expect(naming("pull_request_target")).toEqual(["closed-branch"]);
});

test("no job goes on after an error, and a failed condition stops the step even on the Mac's Bash 3.2", () => {
  expect(
    jobs
      .filter(({ steps, ...job }) =>
        [job, ...steps].some((one) => "continue-on-error" in one),
      )
      .map((one) => one.at),
  ).toEqual([]);
  const conditions = jobs.flatMap(({ at, steps }) =>
    steps.flatMap((step) =>
      (step.run ?? "")
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => /^(! )?\[\[/.test(line))
        .map((line) => `${at}: ${line}`),
    ),
  );
  expect(conditions.length).toBeGreaterThan(0);
  expect(
    conditions.filter((line) => !/\|\| (exit 1|continue)$/.test(line)),
  ).toEqual([]);
});

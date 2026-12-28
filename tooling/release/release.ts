import { appendFileSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import {
  candidateIdOf,
  candidateTag,
} from "../../packages/protocol/src/candidate";
import { newerVersion } from "../../packages/protocol/src/health";
import { SETTINGS_TOPICS } from "../../packages/protocol/src/settings-topics";
import { $, Failed, hashOf, needed, Refused, runCheck } from "./gate";
import { landedBetween, landedLines } from "./landed";
import { phoneBuild } from "./mobile-code";
import { repositoryReader } from "./protection";
import {
  isUnsigned,
  notesOf,
  releaseWords,
  sourceCommits,
} from "./release-text";

/** Check that one candidate may go to everyone, and say what goes out, before anything changes. */

type Asset = { readonly name: string; readonly digest: string | null };
export type Release = {
  readonly tag_name: string;
  readonly draft: boolean;
  readonly prerelease: boolean;
  readonly published_at: string | null;
  readonly body: string | null;
  readonly assets: readonly Asset[];
};
export type Run = {
  readonly id: number;
  readonly status: string;
  readonly conclusion: string | null;
  readonly head_branch: string;
  readonly html_url: string;
};
export type Feed = {
  readonly version: string;
  readonly notes: string;
  readonly commit: string;
};
export type Known = {
  readonly releases: readonly Release[];
  readonly feedOf: (tag: string) => Promise<Feed>;
  readonly runsOf: (commit: string) => Promise<readonly Run[]>;
  readonly testedIn: (run: number) => Promise<string | null>;
  readonly commitOf: (tag: string) => Promise<string | null>;
  readonly landed: (from: string, to: string) => Promise<readonly string[]>;
  readonly wordsFolder: string;
};
export type Going = {
  readonly id: string;
  readonly version: string;
  readonly commit: string;
  readonly run: number;
  /** The number of its iPhone build, or null when it has none. */
  readonly iphone: number | null;
  readonly done: boolean;
  readonly tested: string;
  readonly notes: string;
  readonly summary: string;
};

const STABLE = /^v(\d+\.\d+\.\d+)$/;

const requireTested = (candidate: Release, tested: string): void => {
  const expected = tested.trim().split("\n").sort();
  const held = candidate.assets
    .map(({ name, digest }) => `${digest?.replace(/^sha256:/, "")}  ${name}`)
    .sort();
  if (held.join("\n") !== expected.join("\n"))
    throw new Refused(
      `${candidate.tag_name} no longer holds exactly the files that were tested`,
    );
};

/** The released copy names its own files, so nothing it needs depends on the candidate's page. */
export const feedFor = (feed: string, id: string, version: string): string => {
  const from = `/releases/download/${candidateTag(id)}/`;
  if (!feed.includes(from))
    throw new Failed(`the update file does not name candidate ${id}`);
  return feed.replaceAll(from, `/releases/download/v${version}/`);
};

export const going = async (id: string, known: Known): Promise<Going> => {
  if (!/^[0-9a-f]{8}$/.test(id))
    throw new Refused(
      `"${id}" is not a candidate. Its 8 characters are in Tend under Settings, ${SETTINGS_TOPICS.updates}, and on its page here.`,
    );
  const tag = candidateTag(id);
  const candidate = known.releases.find(
    (one) => one.tag_name === tag && !one.draft,
  );
  const [commit] = sourceCommits(candidate?.body ?? "");
  if (!candidate || !commit?.startsWith(id))
    throw new Refused(`There is no candidate ${id}`);

  const runs = await known.runsOf(commit);
  let run: Run | undefined;
  let tested: string | null = null;
  for (const one of runs) {
    if (one.head_branch !== "main" || one.conclusion !== "success") continue;
    tested = await known.testedIn(one.id);
    if (tested === null) continue;
    run = one;
    break;
  }
  if (run === undefined || tested === null) {
    const passed = runs.some(
      (one) => one.head_branch === "main" && one.conclusion === "success",
    );
    throw new Refused(
      passed
        ? `The record of what was tested in candidate ${id} is gone. Choose a newer one`
        : `The checks of candidate ${id} did not finish${runs[0] ? `: ${runs[0].html_url}` : ""}`,
    );
  }
  requireTested(candidate, tested);

  const feed = await known.feedOf(tag);
  const { version } = feed;
  const built = candidateIdOf(feed.notes);
  if (feed.commit !== commit || built?.commit !== id)
    throw new Refused(`${tag} was not built from ${commit}`);

  const released = known.releases
    .filter((one) => !one.draft && !one.prerelease && STABLE.test(one.tag_name))
    .map((one) => one.tag_name.slice(1))
    .reduce((one, other) => (newerVersion(other, one) ? other : one), "0.0.0");
  const named = await known.commitOf(`v${version}`);
  if (named !== null && named !== commit)
    throw new Refused(
      `Tend ${version} is already released from another candidate. Choose one cut after it.`,
    );
  const done = released === version && named === commit;
  if (!done && !newerVersion(version, released))
    throw new Refused(
      `Candidate ${id} is older than Tend ${released}, which everyone already has`,
    );

  const words = releaseWords(version, known.wordsFolder);
  const found = {
    id,
    version,
    commit,
    run: run.id,
    iphone: isUnsigned(candidate.body ?? "")
      ? null
      : phoneBuild(Number(built.commits)),
    done,
    tested,
    notes: notesOf(commit, candidate.body ?? "", words),
  };
  if (done)
    return {
      ...found,
      summary: `## Candidate ${id} is already Tend ${version} for everyone\n\nIts page stays as it is. This run only does what is left: main's next number and, when on, Google Play.\n`,
    };
  const landed = await known.landed(`v${released}`, commit);
  return {
    ...found,
    summary: [
      `## Candidate ${id} becomes Tend ${version} for everyone`,
      "",
      `It was built on ${candidate.published_at?.replace("T", " at ").replace(/:\d\dZ$/, " UTC")}. Everyone now has Tend ${released}.`,
      "",
      ...(words === null
        ? [`No words for ${version}.`]
        : [
            "### Words on its page",
            "",
            ...words.split(/\r?\n/).map((line) => `> ${line}`.trimEnd()),
          ]),
      "",
      `### What landed since Tend ${released}`,
      "",
      ...landedLines(landed),
      "",
    ].join("\n"),
  };
};

const real = async (): Promise<Known> => {
  const distribution = needed("DISTRIBUTION");
  const get = repositoryReader(needed("GITHUB_REPOSITORY"));
  const releases: Release[] = JSON.parse(
    readFileSync(needed("RELEASES"), "utf8"),
  ).flat();
  return {
    releases,
    feedOf: async (tag) => {
      const answer = await fetch(
        `https://github.com/${distribution}/releases/download/${tag}/latest.json`,
        { signal: AbortSignal.timeout(30_000) },
      );
      if (!answer.ok) throw new Failed(`${tag} has no update file`);
      return answer.json();
    },
    runsOf: async (commit) =>
      (
        await get(
          `actions/workflows/cut-release.yml/runs?head_sha=${commit}&per_page=100`,
        )
      ).workflow_runs,
    testedIn: async (run) => {
      const folder = `${needed("RUNNER_TEMP")}/tested`;
      const repository = needed("GITHUB_REPOSITORY");
      const { artifacts } = await get(
        `actions/runs/${run}/artifacts?name=tested-files&per_page=100`,
      );
      if (!artifacts.some((one: { expired: boolean }) => !one.expired))
        return null;
      rmSync(folder, { recursive: true, force: true });
      await $`gh run download ${run} --repo ${repository} --name tested-files --dir ${folder}`;
      return readFileSync(`${folder}/tested.txt`, "utf8");
    },
    commitOf: async (tag) => {
      const found =
        await $`git rev-parse --verify --quiet ${`refs/tags/${tag}^{commit}`}`.nothrow();
      return found.exitCode === 0 ? found.stdout.toString().trim() : null;
    },
    landed: async (from, to) => {
      await $`git merge-base --is-ancestor ${to} refs/remotes/origin/main`;
      return landedBetween(from, to);
    },
    wordsFolder: import.meta.dir,
  };
};

const check = async (): Promise<void> => {
  const summary = needed("GITHUB_STEP_SUMMARY");
  try {
    const found = await going(needed("CANDIDATE").trim(), await real());
    appendFileSync(summary, found.summary);
    writeFileSync(needed("NOTES"), found.notes);
    writeFileSync(join(needed("RUNNER_TEMP"), "tested.txt"), found.tested);
    for (const key of ["id", "version", "commit", "run", "done"] as const)
      appendFileSync(needed("GITHUB_OUTPUT"), `${key}=${found[key]}\n`);
    appendFileSync(needed("GITHUB_OUTPUT"), `iphone=${found.iphone ?? ""}\n`);
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    appendFileSync(summary, `## Nothing was released\n\n${why}.\n`);
    throw error;
  }
};

const renameFeed = (folder: string): void => {
  const file = join(folder, "latest.json");
  const sums = join(folder, "SHA256SUMS");
  const before = hashOf(file);
  writeFileSync(
    file,
    feedFor(readFileSync(file, "utf8"), needed("ID"), needed("VERSION")),
  );
  const listed = readFileSync(sums, "utf8");
  if (!listed.includes(before))
    throw new Failed("SHA256SUMS does not list the update file");
  writeFileSync(sums, listed.replace(before, hashOf(file)));
};

if (import.meta.main)
  await runCheck("release", async () => {
    const [verb, folder] = process.argv.slice(2);
    if (verb === undefined) return check();
    if (verb === "feed" && folder !== undefined) return renameFeed(folder);
    throw new Refused("usage: bun tooling/release/release.ts [feed <folder>]");
  });

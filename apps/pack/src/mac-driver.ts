import {
  outputWords,
  succeeded,
  type Command,
  type Files,
  type Output,
  type Processes,
} from "../../../packages/world/src/index";

const VERSION = "0.84.1";
const FOLDER = `cua-driver-rs-${VERSION}-darwin-arm64-cli`;

/** The one cua-driver release Tend ships. Change the version and the digest together. */
export const DRIVER = {
  url: `https://github.com/trycua/cua/releases/download/cua-driver-rs-v${VERSION}/${FOLDER}.tar.gz`,
  sha256: "2f5b54610ee9d72e81e377697edba34b207c2c7d22b84fbf6c9efbe4cbec4748",
  program: `${FOLDER}/CuaDriver.app/Contents/MacOS/cua-driver`,
  words: [`${FOLDER}/LICENSE`, `${FOLDER}/THIRD_PARTY_NOTICES.md`],
} as const;

type Env = Command["env"];

/** Puts the pinned cua-driver and its licences in the app, or says why it could not. */
export const macDriver = async (
  {
    files,
    processes,
  }: { readonly files: Files; readonly processes: Processes },
  repo: string,
  contents: string,
  env: Env,
): Promise<string | null> => {
  const cache = `${repo}/.cache/tend/cua-driver/${DRIVER.sha256}`;
  const archive = `${cache}/driver.tar.gz`;
  const run = (
    program: string,
    args: readonly string[],
    input = "",
  ): Promise<Output> =>
    processes.run(
      { program, args, cwd: "/", env, stdin: new TextEncoder().encode(input) },
      null,
    );
  const isPinned = async (): Promise<boolean> =>
    (await files.kind(archive)).kind === "file" &&
    succeeded(
      await run(
        "/usr/bin/shasum",
        ["--algorithm", "256", "--check", "--status"],
        `${DRIVER.sha256}  ${archive}\n`,
      ),
    );
  if (!(await isPinned())) {
    const fetched = await run("/usr/bin/curl", [
      "--fail",
      "--silent",
      "--show-error",
      "--location",
      // GitHub answers a busy runner with 403 or 429 for a while, and sometimes slowly.
      "--retry",
      "6",
      "--retry-all-errors",
      "--retry-max-time",
      "300",
      "--connect-timeout",
      "20",
      "--speed-limit",
      "10000",
      "--speed-time",
      "30",
      "--create-dirs",
      "--output",
      archive,
      DRIVER.url,
    ]);
    if (!succeeded(fetched))
      return `cua-driver ${VERSION} was not downloaded from ${DRIVER.url} (sha256 ${DRIVER.sha256}): ${outputWords(fetched)}`;
    if (!(await isPinned()))
      return `cua-driver ${VERSION} from ${DRIVER.url} is not the file Tend pins, sha256 ${DRIVER.sha256}, so the app was not built.`;
  }
  const opened = await run("/usr/bin/tar", [
    "-xzf",
    archive,
    "-C",
    cache,
    DRIVER.program,
    ...DRIVER.words,
  ]);
  if (!succeeded(opened))
    return `cua-driver ${VERSION} could not be unpacked: ${outputWords(opened)}`;
  await files.writeProgram(
    `${contents}/MacOS/cua-driver`,
    await files.read(`${cache}/${DRIVER.program}`),
  );
  for (const path of DRIVER.words)
    await files.writeAtomic(
      `${contents}/Resources/licenses/cua-driver/${path.slice(FOLDER.length + 1)}`,
      await files.read(`${cache}/${path}`),
    );
  return null;
};

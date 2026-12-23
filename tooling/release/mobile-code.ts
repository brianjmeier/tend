const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
export const PHONE_BUILD_BASE = 2000;

export const mobileCode = (version: string): number => {
  const parsed = SEMVER.exec(version);
  if (!parsed) throw new Error("Expected a stable major.minor.patch version");
  const major = Number(parsed[1]),
    minor = Number(parsed[2]),
    patch = Number(parsed[3]);
  const code = PHONE_BUILD_BASE + major * 1000000 + minor * 1000 + patch;
  if (minor >= 1000 || patch >= 1000 || code > 2100000000)
    throw new Error(
      "Version cannot be represented as a monotonic phone build number",
    );
  return code;
};

const CANDIDATE_BUILDS = 10000;

/** The number a phone build carries: it grows with main, above every number the versions gave until 0.0.25. */
export const phoneBuild = (commits: number): number => {
  if (!Number.isSafeInteger(commits) || commits < 1 || commits > 2000000000)
    throw new Error("Expected main's number of commits");
  return CANDIDATE_BUILDS + commits;
};

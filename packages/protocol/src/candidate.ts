const CUT_FROM_MAIN = /^([1-9]\d{0,17})\.([0-9a-f]{8})\.[0-9a-f]{12}$/;

export type CandidateId = {
  readonly commits: string;
  readonly commit: string;
};

export const versionOfBuild = (build: string): string => build.split("+")[0]!;

export const candidateIdOf = (build: string): CandidateId | null => {
  const found = CUT_FROM_MAIN.exec(
    build.slice(versionOfBuild(build).length + 1),
  );
  return found === null ? null : { commits: found[1]!, commit: found[2]! };
};

export const candidateDigest = (cut: CandidateId, digest: string): string =>
  `${cut.commits}.${cut.commit}.${digest}`;

export const candidateTag = (commit: string): string => `candidate-${commit}`;

export const releasePage = (build: string): string => {
  const cut = candidateIdOf(build);
  return cut === null ? `v${versionOfBuild(build)}` : candidateTag(cut.commit);
};

export const buildCalled = (build: string): string => {
  const cut = candidateIdOf(build);
  const version = versionOfBuild(build);
  return cut === null ? version : `${version} (${cut.commit})`;
};

export const isGitHubsMac = (
  env: Readonly<Record<string, string | undefined>>,
  platform: string,
): boolean =>
  platform === "darwin" &&
  env.GITHUB_ACTIONS === "true" &&
  env.RUNNER_ENVIRONMENT === "github-hosted";

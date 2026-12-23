/** Whether this is a Mac of GitHub's own, the only place the real driver is started for a test. A person's Mac says CI too, when it checks a change for GitHub. */
export const isGitHubsMac = (
  env: Readonly<Record<string, string | undefined>>,
  platform: string,
): boolean =>
  platform === "darwin" &&
  env.GITHUB_ACTIONS === "true" &&
  env.RUNNER_ENVIRONMENT === "github-hosted";

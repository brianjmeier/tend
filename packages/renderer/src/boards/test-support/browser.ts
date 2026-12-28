import { test } from "bun:test";
import { realWorld } from "../../../../world/src/real";

export const hasBrowser =
  process.platform === "darwin" ||
  [
    "chromium",
    "chromium-browser",
    "google-chrome",
    "google-chrome-stable",
  ].some((program) => Bun.which(program) !== null);

if (process.env.RUNNER_ENVIRONMENT === "github-hosted") {
  if (!hasBrowser)
    throw new Error(
      "Board export tests require Chrome or Chromium on this runner.",
    );
  // Bun shares one browser per process. Verify its cold start before timing individual exports.
  const view = realWorld().openWebView(160, 100);
  try {
    await view.navigate("data:text/html,<title>Board</title>");
    if ((await view.evaluate("document.title")) !== "Board")
      throw new Error(
        "The board preview browser failed to load its first page.",
      );
  } finally {
    view.close();
  }
}

export const browserTest = test.skipIf(!hasBrowser);

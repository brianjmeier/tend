import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";

import { CHECKOUT } from "./real";

const journey = JSON.stringify(`${CHECKOUT}/tests/journeys/real`);
const world = JSON.stringify(`${CHECKOUT}/packages/world/src/real`);

/** Whether a page opened by `code` reached the browser that the person of this home has open. */
const reachesTheirs = async (code: string): Promise<boolean> => {
  const home = await mkdtemp(`${tmpdir()}/tend-browser-`);
  let reached = false;
  const theirs = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: () => {
      reached = true;
      return new Response(null, { status: 400 });
    },
  });
  try {
    const profile = `${home}/.config/google-chrome`;
    await mkdir(profile, { recursive: true });
    await Bun.write(
      `${profile}/DevToolsActivePort`,
      `${theirs.port}\n/devtools/browser/theirs`,
    );
    const child = Bun.spawn(
      [
        process.execPath,
        "-e",
        `const open = async () => { ${code} };
         await Promise.race([open().catch(() => {}), Bun.sleep(500)]);
         process.exit(0);`,
      ],
      {
        cwd: home,
        env: { HOME: home, PATH: process.env.PATH ?? "" },
        stdio: ["ignore", "ignore", "ignore"],
      },
    );
    await child.exited;
    return reached;
  } finally {
    await theirs.stop(true);
    await rm(home, { recursive: true, force: true });
  }
};

// On a Mac a page opens in WebKit, which has no running browser to join.
test.skipIf(process.platform === "darwin")(
  "a page Tend opens never joins the browser the person has open",
  async () => {
    const [joins, inJourney, inBoard] = await Promise.all([
      reachesTheirs(
        `await new Bun.WebView({ backend: "chrome" }).navigate("about:blank");`,
      ),
      reachesTheirs(
        `const { browser } = await import(${journey}); await browser("about:blank", "/tmp").page.open();`,
      ),
      reachesTheirs(
        `const { realWorld } = await import(${world}); await realWorld().openWebView(160, 100).navigate("about:blank");`,
      ),
    ]);
    expect({ joins, inJourney, inBoard }).toEqual({
      joins: true,
      inJourney: false,
      inBoard: false,
    });
  },
);

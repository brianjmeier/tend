import { expect, test } from "bun:test";
import {
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readlink,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { boardHome } from "../../packages/world/src/real-browser";
import { realWorld } from "../../packages/world/src/real";
import { hostname, tmpdir } from "node:os";

import { limited } from "./journey";
import { CHECKOUT } from "./real";

const journey = JSON.stringify(`${CHECKOUT}/tests/journeys/real`);
const world = JSON.stringify(`${CHECKOUT}/packages/world/src/real`);

const reachesTheirs = async (code: string): Promise<boolean> => {
  const home = await mkdtemp(`${tmpdir()}/tend-browser-`);
  const reached = Promise.withResolvers<boolean>();
  const theirs = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: () => {
      reached.resolve(true);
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
    const child = Bun.spawn([process.execPath, "-e", code], {
      cwd: home,
      env: { HOME: home, TMPDIR: home, PATH: process.env.PATH ?? "" },
      stdio: ["ignore", "ignore", "inherit"],
    });
    try {
      const opened = child.exited.then((exit) => {
        if (exit !== 0)
          throw new Error(`Opening the isolated browser failed (${exit})`);
        return false;
      });
      return await limited(
        Promise.race([opened, reached.promise]),
        30_000,
        "Chrome did not open",
      );
    } finally {
      if (child.exitCode === null) child.kill();
      await child.exited;
    }
  } finally {
    await theirs.stop(true);
    await rm(home, { recursive: true, force: true });
  }
};

if (process.platform !== "linux")
  throw new Error("The Chrome isolation probe requires Linux.");

const settled = async (profile: string): Promise<void> => {
  const lock = `${profile}/SingletonLock`;
  const host = hostname();
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const info = await lstat(lock).catch(() => null);
    if (!info) return;
    const target = await readlink(lock).catch(() => "");
    const pid = Number(target.slice(target.lastIndexOf("-") + 1));
    if (!Number.isInteger(pid) || pid <= 0 || target !== `${host}-${pid}`)
      return;
    try {
      process.kill(pid, 0);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ESRCH") return;
    }
    await Bun.sleep(50);
  }
};

test("the board browser reuses its private profile across launcher changes and a restart", async () => {
  const root = await realpath(await mkdtemp(`${tmpdir()}/tend-export-`));
  try {
    const under = `${root}/daemon`;
    const personal = `${root}/person`;
    const link = `${root}/custom-chrome`;
    const script = `${root}/forward`;
    await mkdir(under, { mode: 0o700 });
    await mkdir(personal);
    await writeFile(`${personal}/marker`, "kept");
    const env = realWorld().env;
    const browser = boardHome(under, env).executable();
    const wrapper =
      browser === "/usr/lib/chromium/chromium" &&
      (await Bun.file("/usr/bin/chromium").exists())
        ? "/usr/bin/chromium"
        : link;
    await symlink(browser, link);
    await writeFile(script, `#!/bin/sh\nexec "${wrapper}" "$@"\n`, {
      mode: 0o700,
    });
    const code = `
      const {webViewsIn, realWorld, openOwnView} = await import(${world});
      const {boardHome} = await import(${JSON.stringify(`${CHECKOUT}/packages/world/src/real-browser`)});
      const open = webViewsIn(${JSON.stringify(under)}, realWorld().env);
      for (const title of ["Fern", "Moss"]) {
        const page = open(160, 100);
        try {
          await page.navigate("data:text/html,<title>"+title+"</title>");
          if (await page.evaluate("document.title") !== title) throw Error("Wrong page");
        } catch (error) {
          console.error("failed", { path: process.env.BUN_CHROME_PATH, resolved: boardHome(${JSON.stringify(under)}, realWorld().env).executable(), title });
          class Verbose extends Bun.WebView {
            constructor(options) {
              super(typeof options.backend === "object" ? { ...options, backend: { ...options.backend, stderr: "inherit" } } : options);
            }
          }
          const probe = openOwnView(process.platform, Verbose, { width: 160, height: 100 }, boardHome(${JSON.stringify(under)}, realWorld().env));
          await probe.navigate("about:blank").catch((e) => console.error("probe:", e));
          probe.close();
          throw error;
        } finally { page.close(); }
      }
    `;
    for (const path of [browser, link, script]) {
      const child = Bun.spawn([process.execPath, "-e", code], {
        cwd: root,
        env: {
          HOME: personal,
          TMPDIR: root,
          PATH: env.var("PATH") ?? "",
          BUN_CHROME_PATH: path,
        },
        stdio: ["ignore", "ignore", "inherit"],
      });
      try {
        expect(
          await limited(
            child.exited,
            30_000,
            `Board browser did not finish (${path})`,
          ),
        ).toBe(0);
      } finally {
        if (child.exitCode === null) child.kill();
        await child.exited;
      }
      const profile = `${under}/browser/profile`;
      await settled(profile);
      expect(await readdir(profile)).toContain("Default");
      const marker = `${profile}/tend-probe`;
      if (path === browser) await writeFile(marker, "Fern", { flag: "wx" });
      expect(await Bun.file(marker).text()).toBe("Fern");
      expect(await readdir(personal)).toEqual(["marker"]);
      expect(
        (await readdir(root)).filter((name) => name.endsWith(".bun-chrome")),
      ).toEqual([]);
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 90_000);

test("a page Tend opens never joins the browser the person has open", async () => {
  const [joins, inJourney, inBoard] = await Promise.all([
    reachesTheirs(
      `await new Bun.WebView({ backend: "chrome" }).navigate("about:blank");`,
    ),
    reachesTheirs(
      `const { browser } = await import(${journey}); const app = browser("about:blank", "."); try { await app.page.open(); } finally { app.close(); }`,
    ),
    reachesTheirs(
      `const { realWorld } = await import(${world}); const view = realWorld().openWebView(160, 100); try { await view.navigate("about:blank"); } finally { view.close(); }`,
    ),
  ]);
  expect({ joins, inJourney, inBoard }).toEqual({
    joins: true,
    inJourney: false,
    inBoard: false,
  });
}, 45_000);

import {
  chmod,
  mkdir,
  mkdtemp,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { createServer } from "node:net";
import { resolve } from "node:path";

import { PORT } from "../../apps/app/proxy";
import { PROGRAM } from "../tracer/daemon";
import { limited, type Evidence, type Page } from "./journey";

export const CHECKOUT = resolve(import.meta.dir, "../..");
const STARTS_WITHIN_MS = 15_000;
const SEEN_WITHIN_MS = 15_000;
/** With the start, under the minute a listener in Tend has for one run. */
const WALKED_WITHIN_MS = 25_000;
const KEPT_WITHIN_MS = 3_000;
const LOOK_MS = 50;

const freePort = (): Promise<number> =>
  new Promise((settled, failed) => {
    const server = createServer();
    server.once("error", failed);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" ? address?.port : undefined;
      server.close(() =>
        port === undefined
          ? failed(new Error("this computer gave no free port"))
          : settled(port),
      );
    });
  });

export type Development = {
  readonly url: string;
  stop(): Promise<void>;
};

/** Everything it is told. Nothing of the person running it comes along, such as a socket or a sign-in. */
export const strangerEnv = (
  home: string,
  port: number,
): Readonly<Record<string, string>> => ({
  HOME: home,
  PATH: `${home}/bin:/usr/bin:/bin:/usr/sbin:/sbin`,
  LANG: "en_US.UTF-8",
  [PORT]: String(port),
});

/** `bun run dev` for a person who does not exist: an empty home, and one stand-in agent program. */
export const development = async (
  log: string,
  begun: (stop: () => Promise<void>) => void,
): Promise<Development> => {
  // A socket's path is short, and the usual temporary folder on a Mac is not.
  const home = await realpath(await mkdtemp("/tmp/tend-qa-"));
  const bin = `${home}/bin`;
  await mkdir(bin);
  await writeFile(`${bin}/claude`, PROGRAM);
  await chmod(`${bin}/claude`, 0o755);
  await symlink(process.execPath, `${bin}/bun`);
  await symlink(process.execPath, `${bin}/node`);
  const port = await freePort();
  const url = `http://127.0.0.1:${port}/`;
  const output = Bun.file(log);
  const dev = Bun.spawn([process.execPath, "apps/app/dev.ts"], {
    cwd: CHECKOUT,
    env: strangerEnv(home, port),
    stdin: "ignore",
    stdout: output,
    stderr: output,
  });
  const stop = async (): Promise<void> => {
    dev.kill("SIGTERM");
    await dev.exited;
    await rm(home, { recursive: true, force: true });
  };
  begun(stop);
  const until = performance.now() + STARTS_WITHIN_MS;
  while (
    !(await fetch(url).then(
      (answer) => answer.ok,
      () => false,
    ))
  ) {
    if (dev.exitCode === null && performance.now() < until) {
      await Bun.sleep(LOOK_MS);
      continue;
    }
    const why =
      dev.exitCode === null
        ? `did not answer within ${STARTS_WITHIN_MS / 1000} s`
        : `ended with ${dev.exitCode}`;
    await stop();
    throw new Error(`Tend in development ${why}: ${log}`);
  }
  return { url, stop };
};

/** The page's own reading of itself, run inside it. */
const FIND = `(wanted) => [...document.querySelectorAll("button, a, textarea, input, [role=button]")].find((one) =>
  one.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && !one.closest("[inert]") && !one.disabled &&
  (one.getAttribute("aria-label") ?? one.innerText ?? "").trim() === wanted)`;

export type Browser = {
  readonly page: Page;
  readonly evidence: Evidence;
  close(): void;
};

export const browser = (url: string, folder: string): Browser => {
  const said: string[] = [];
  const last = performance.now() + WALKED_WITHIN_MS;
  const view = new Bun.WebView({
    width: 1280,
    height: 800,
    backend: process.platform === "darwin" ? "webkit" : "chrome",
    console: (kind: string, ...words: unknown[]) => {
      said.push(`${kind}: ${words.map(String).join(" ")}`);
    },
  });
  const shown = async (): Promise<string> =>
    String(await view.evaluate("document.body.innerText"));
  const until = (what: string, look: () => Promise<boolean>): Promise<void> => {
    const from = performance.now();
    const end = Math.min(from + SEEN_WITHIN_MS, last);
    const looking = async (): Promise<void> => {
      while (performance.now() < end && !(await look()))
        await Bun.sleep(LOOK_MS);
      if (performance.now() >= end) await new Promise(() => {});
    };
    return limited(
      looking(),
      end - from,
      `${what} was not there within ${Math.max(0, Math.round((end - from) / 1000))} s`,
    );
  };
  /** Marks what was found, so the press waits for it to stand still and be on top. */
  const found = async (name: string): Promise<string> => {
    const mark = "data-journey";
    await until(
      `"${name}"`,
      async () =>
        (await view.evaluate(
          `(() => { document.querySelector("[${mark}]")?.removeAttribute("${mark}"); const one = (${FIND})(${JSON.stringify(name)}); one?.setAttribute("${mark}", ""); return one !== undefined; })()`,
        )) === true,
    );
    return `[${mark}]`;
  };
  const press = async (name: string): Promise<void> => {
    const mark = await found(name);
    const left = Math.min(SEEN_WITHIN_MS, last - performance.now());
    await limited(
      view.click(mark, { timeout: Math.max(1, left) }),
      left,
      `"${name}" could not be pressed`,
    );
  };
  return {
    page: {
      open: () =>
        limited(
          view.navigate(url),
          last - performance.now(),
          "the page did not open",
        ),
      press,
      write: async (field, words) => {
        await press(field);
        await limited(
          view.type(words),
          last - performance.now(),
          `nothing could be written in "${field}"`,
        );
      },
      sees: (words) =>
        until(`"${words}"`, async () => (await shown()).includes(words)),
    },
    evidence: {
      keep: (name) => {
        const picture = `${folder}/${name}.jpg`;
        const text = `${folder}/${name}.txt`;
        const kept = async (): Promise<readonly string[]> => {
          await Bun.write(
            picture,
            await view.screenshot({ format: "jpeg", quality: 70 }),
          );
          await Bun.write(text, `${await shown()}\n\n${said.join("\n")}\n`);
          return [picture, text];
        };
        return limited(kept(), KEPT_WITHIN_MS, "the page gave no picture");
      },
    },
    close: () => view.close(),
  };
};

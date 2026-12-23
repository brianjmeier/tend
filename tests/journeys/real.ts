import {
  chmod,
  mkdir,
  open,
  realpath,
  symlink,
  writeFile,
} from "node:fs/promises";
import { createServer } from "node:net";
import { resolve } from "node:path";

import { WHILE_HELD } from "../../apps/app/dev";
import { PORT } from "../../apps/app/proxy";
import { OWN_BROWSER } from "../../packages/world/src/real";
import { PROGRAM } from "../tracer/daemon";
import { scratch } from "../tracer/scratch";
import { limited, type Evidence, type Page } from "./journey";

export const CHECKOUT = resolve(import.meta.dir, "../..");
const STARTS_WITHIN_MS = 15_000;
const SEEN_WITHIN_MS = 15_000;
/** With the start, under the minute a listener in Tend has for one run. */
const WALKED_WITHIN_MS = 25_000;
const KEPT_WITHIN_MS = 3_000;
const LOOK_MS = 50;

export const freePort = (): Promise<number> =>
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

const PORTS_TRIED = 3;

export const answersAsTend = (
  url: string,
  given: AbortSignal,
): Promise<boolean> =>
  fetch(url, { signal: given })
    .then((answer) => answer.text())
    .then(
      (page) => page.includes("/src/main.tsx"),
      () => false,
    );

/**
 * False once `given` ends first. Tend says where it serves only when the port is its own, and until
 * then another program may hold it, so nothing is asked before.
 */
export const servesTend = async (
  url: string,
  said: () => Promise<string>,
  given: AbortSignal,
  pause: () => Promise<void>,
): Promise<boolean> => {
  while (!given.aborted) {
    if ((await said()).includes(url) && (await answersAsTend(url, given)))
      return true;
    await pause();
  }
  return false;
};

export const howEnded = async (child: {
  readonly exited: Promise<number>;
  readonly signalCode: string | number | null;
}): Promise<string> => {
  const code = await child.exited;
  return child.signalCode === null
    ? `ended with ${code}`
    : `ended by ${child.signalCode}`;
};

class PortTaken extends Error {}

/** Another program can take a free port first. That is no fault of Tend's, so another port is tried. */
export const development = async (
  log: string,
  begun: (stop: () => Promise<void>) => void,
  port: () => Promise<number>,
): Promise<Development> => {
  for (let tried = 1; ; tried += 1)
    try {
      return await developmentOn(log, begun, await port());
    } catch (error) {
      if (!(error instanceof PortTaken) || tried === PORTS_TRIED) throw error;
    }
};

/** `bun run dev` for a person who does not exist: an empty home, and one stand-in agent program. */
const developmentOn = async (
  log: string,
  begun: (stop: () => Promise<void>) => void,
  port: number,
): Promise<Development> => {
  // A socket's path is short, and the usual temporary folder on a Mac is not.
  const { root, end } = await scratch("/tmp/tend-qa-");
  const home = await realpath(root);
  const bin = `${home}/bin`;
  await mkdir(bin);
  await writeFile(`${bin}/claude`, PROGRAM);
  await chmod(`${bin}/claude`, 0o755);
  await symlink(process.execPath, `${bin}/bun`);
  await symlink(process.execPath, `${bin}/node`);
  const url = `http://127.0.0.1:${port}/`;
  // One handle for both, or what one says is written over the other.
  const output = await open(log, "w");
  const dev = Bun.spawn([process.execPath, "apps/app/dev.ts", WHILE_HELD], {
    cwd: CHECKOUT,
    env: strangerEnv(home, port),
    stdin: "pipe",
    stdout: output.fd,
    stderr: output.fd,
  });
  await output.close();
  const ended = new AbortController();
  void dev.exited.then(() => ended.abort());
  const given = AbortSignal.any([
    ended.signal,
    AbortSignal.timeout(STARTS_WITHIN_MS),
  ]);
  const stop = async (): Promise<void> => {
    dev.kill("SIGTERM");
    await dev.exited;
    await end();
  };
  begun(stop);
  const said = (): Promise<string> => Bun.file(log).text();
  if (!(await servesTend(url, said, given, () => Bun.sleep(LOOK_MS)))) {
    const why = ended.signal.aborted
      ? await howEnded(dev)
      : `did not answer within ${STARTS_WITHIN_MS / 1000} s`;
    await stop();
    if (new RegExp(`Port ${port} is already in use`).test(await said()))
      throw new PortTaken(`port ${port} was taken`);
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
    backend: OWN_BROWSER,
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

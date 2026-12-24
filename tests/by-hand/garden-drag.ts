import {
  chmod,
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

import { lines } from "../../packages/programs/src/lines";
import {
  RoleId,
  startedBy,
  type Answer,
  type TendyId,
  type TendyLine,
} from "../../packages/protocol/src/index";
import { installUnder } from "../../packages/world/src/install";
import {
  DAEMON_ENV,
  MAIN,
  PROGRAM,
  programmed,
  sender,
  standingIn,
  waiting,
} from "../tracer/daemon";

const USAGE = `usage: bun tests/by-hand/garden-drag.ts <port>
  port  a free port for the dev page, as in bun run dev --port <port>

Starts a daemon on the stand-in under a scratch folder, Home with four gardens, the dev page on the port,
and drives it with playwright-cli: Archive is dragged above Ledger, and Intake into Billing, two levels down, with a why;
Archive and Billing agree as themselves; the page is reloaded and the sidebar must still show both.`;

const ROOT = resolve(import.meta.dir, "../..");
const SESSION = "garden-drag";
const WAIT_MS = 20_000;
const WHY = "the billing work lives in Billing now";

type Row = { readonly id: string; readonly level: number };

const fail = (why: string): never => {
  throw new Error(why);
};

const port = Number(process.argv[2]);
if (process.argv.length !== 3 || !Number.isInteger(port) || port <= 0) {
  process.stderr.write(`${USAGE}\n`);
  process.exit(1);
}

const browser = async (...args: readonly string[]): Promise<string> => {
  const child = Bun.spawn(["playwright-cli", `-s=${SESSION}`, ...args], {
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (code !== 0 || out.includes("### Error"))
    throw new Error(`playwright-cli ${args[0]} failed: ${out}${err}`);
  return out;
};

const resultOf = (out: string): string =>
  /### Result\n([\s\S]*?)(\n###|$)/.exec(out)?.[1]?.trim() ??
  fail(`playwright-cli gave no result: ${out}`);

const rowsOnPage = async (): Promise<readonly Row[]> => {
  await browser(
    "run-code",
    `async (page) => {
    const folded = page.locator('[role="tree"]').getByRole("button", { name: /^Unfold / })
    while ((await folded.count()) > 0) await folded.first().click()
  }`,
  );
  return JSON.parse(
    JSON.parse(
      resultOf(
        await browser(
          "eval",
          `() => JSON.stringify([...document.querySelectorAll('[role="tree"] [data-garden]')].map((one) => ({ id: one.dataset.garden, level: Number(one.getAttribute("aria-level")) })))`,
        ),
      ),
    ),
  ) as readonly Row[];
};

const dragged = (from: string, to: string, part: number): Promise<string> =>
  browser(
    "run-code",
    `async (page) => {
      const box = async (id) => page.locator('[role="tree"] [data-garden="' + id + '"]').boundingBox()
      const a = await box("${from}")
      const b = await box("${to}")
      await page.mouse.move(a.x + 40, a.y + a.height / 2)
      await page.mouse.down()
      await page.mouse.move(a.x + 40, a.y + a.height / 2 + 12, { steps: 3 })
      await page.mouse.move(b.x + 40, b.y + b.height * ${part}, { steps: 6 })
      await page.mouse.up()
    }`,
  );

const shownOnPage = (tendy: string): Promise<string> =>
  browser(
    "run-code",
    `async (page) => { await page.locator('[role="tree"] [data-garden="${tendy}"]').waitFor() }`,
  );

const asked = (): Promise<string> =>
  browser(
    "run-code",
    `async (page) => {
      const dialog = page.getByRole("alertdialog")
      await dialog.getByLabel("Why").fill(${JSON.stringify(WHY)})
      await dialog.getByRole("button", { name: "Ask to move" }).click()
    }`,
  );

const root = await mkdtemp(`${tmpdir()}/tend-garden-drag-`);
const under = `${root}/u`;
const socket = installUnder(under).socket;
const program = `${root}/program`;
await writeFile(program, PROGRAM);
await chmod(program, 0o755);
const daemon = Bun.spawn(
  [
    process.execPath,
    MAIN,
    "--under",
    under,
    "--code",
    ROOT,
    "--build",
    "garden-drag",
  ],
  { env: DAEMON_ENV, stdin: "ignore", stdout: "pipe", stderr: "inherit" },
);
let dev: Bun.Subprocess<"ignore", "pipe", "inherit"> | null = null;
let opened = false;
try {
  const first = await lines(daemon.stdout).next();
  if (first.done || !first.value.includes(socket))
    fail(
      `the daemon did not say it listens on ${socket}: ${first.value ?? "it ended"}`,
    );
  const credential = `${under}/credentials/app`;
  const app = await readFile(credential, "utf8");
  const send = sender(socket);
  await programmed(socket, app, standingIn(program, ["local"]));
  const { until } = await waiting(socket, app, AbortSignal.timeout(WAIT_MS));
  const roster = async (): Promise<readonly TendyLine[]> =>
    (await send("POST", "/v1/rpc/tendies.list", app, {}))
      .body as readonly TendyLine[];
  const home = (await roster()).find((one) => one.parent === null)!.id;
  await send("POST", "/v1/rpc/settings.write", app, {
    tendy: home,
    id: "gate.safety",
    path: [],
    value: "yolo",
  });
  const started = async (name: string, parent: TendyId): Promise<TendyId> => {
    const answer = (
      await send("POST", "/v1/rpc/tendies.start", app, {
        name,
        role: RoleId.spelled("gardener"),
        parent,
        brief: "",
        machine: "local",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      })
    ).body as Answer;
    return (
      startedBy(answer) ??
      fail(`${name} did not start: ${JSON.stringify(answer)}`)
    );
  };
  const ledger = await started("Ledger", home);
  const billing = await started("Billing", ledger);
  const archive = await started("Archive", home);
  const intake = await started("Intake", archive);
  const tokenOf = async (tendy: TendyId): Promise<string> => {
    const file = `${under}/worktrees/${tendy}/token`;
    await until(
      `${tendy}'s token`,
      () =>
        stat(file).then(
          () => true,
          () => false,
        ),
      (there) => there,
    );
    return readFile(file, "utf8");
  };
  const tokens = new Map([
    [archive, await tokenOf(archive)],
    [billing, await tokenOf(billing)],
  ]);
  const agreed = async (head: TendyId): Promise<Answer> =>
    (
      await send("POST", "/v1/rpc/tools.call", tokens.get(head)!, {
        call: "garden.answerMove",
        input: { tendy: intake, head, answer: "agree", words: "it fits here" },
      })
    ).body as Answer;

  dev = Bun.spawn(
    ["bun", "run", "dev", "--port", String(port), "--strictPort"],
    {
      cwd: ROOT,
      env: {
        ...process.env,
        TEND_DEV_SOCKET: socket,
        TEND_DEV_CREDENTIAL: credential,
      },
      stdin: "ignore",
      stdout: "pipe",
      stderr: "inherit",
    },
  );
  for await (const line of lines(dev.stdout))
    if (line.includes(`:${port}/`)) break;
  await browser("open", `http://127.0.0.1:${port}/`);
  opened = true;
  await browser("resize", "1440", "900");
  await shownOnPage(intake);

  const expected: readonly Row[] = [
    { id: home, level: 1 },
    { id: archive, level: 2 },
    { id: ledger, level: 2 },
    { id: billing, level: 3 },
    { id: intake, level: 4 },
  ];

  await dragged(archive, ledger, 0.1);
  await until(
    "Archive placed first in Home",
    roster,
    (all) => all.filter((one) => one.parent === home)[0]?.id === archive,
  );
  await dragged(intake, billing, 0.5);
  await asked();
  await browser(
    "run-code",
    `async (page) => {
    await page.getByRole("button", { name: "Agree to move Intake from Archive into Billing" }).nth(1).waitFor()
    await page.locator('[role="tree"]').getByText(${JSON.stringify(WHY)}, { exact: false }).nth(1).waitFor()
  }`,
  );
  const answers = [await agreed(billing), await agreed(archive)];
  if (answers.some((answer) => answer.kind !== "done"))
    fail(`Billing and Archive did not both agree: ${JSON.stringify(answers)}`);
  await until(
    "Intake grown in Billing",
    roster,
    (all) => all.find((one) => one.id === intake)?.parent === billing,
  );
  const before = await rowsOnPage();
  await browser("reload");
  await shownOnPage(archive);
  const after = await rowsOnPage();
  const shown = (rows: readonly Row[]): string => JSON.stringify(rows);
  if (shown(before) !== shown(expected) || shown(after) !== shown(expected))
    fail(
      `the sidebar does not hold both:\nexpected ${shown(expected)}\nbefore the reload ${shown(before)}\nafter it ${shown(after)}`,
    );
  process.stdout.write(
    "pass: Archive stands first in Home and Intake grows in Billing, on the page before and after a reload\n",
  );
} catch (error) {
  process.stderr.write(
    `fail: ${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exitCode = 1;
  if (opened)
    await browser(
      "screenshot",
      "--filename",
      `${ROOT}/.cache/garden-drag-failed.png`,
    ).then(
      () =>
        process.stderr.write(
          `the page as it failed: ${ROOT}/.cache/garden-drag-failed.png\n`,
        ),
      () => undefined,
    );
} finally {
  if (opened) await browser("close").catch(() => "");
  dev?.kill("SIGTERM");
  await dev?.exited;
  daemon.kill("SIGTERM");
  await daemon.exited;
  await rm(root, { recursive: true, force: true });
}

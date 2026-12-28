import { afterAll, describe, expect, test } from "bun:test";
import {
  chmod,
  mkdir,
  mkdtemp,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { Command, Exit, Output } from "./index";
import { realProcesses } from "./real";
import { asTend } from "./real-launch";
import { bunWhich, type Which } from "./real-which";

const ROOT = await realpath(await mkdtemp(join(tmpdir(), "tend-which-")));

afterAll(async () => {
  await rm(ROOT, { recursive: true, force: true });
});

let made = 0;

const folder = async (): Promise<string> => {
  made += 1;
  const at = join(ROOT, `bin-${made}`);
  await mkdir(at);
  return at;
};

const placed = async (
  bin: string,
  name: string,
  says: string,
): Promise<void> => {
  await writeFile(join(bin, name), `#!/bin/sh\necho ${says}\n`);
  await chmod(join(bin, name), 0o755);
};

const counted = () => {
  const asked: string[] = [];
  const which: Which = (program, cwd, path) => {
    asked.push(`${program} ${path ?? ""}`);
    return bunWhich(program, cwd, path);
  };
  return { asked, which };
};

const command = (program: string, path: string): Command => ({
  program,
  args: [],
  cwd: ROOT,
  env: [["PATH", path]],
  stdin: new Uint8Array(),
});

const said = (output: Output): string =>
  output.exit.kind === "code"
    ? new TextDecoder().decode(output.stdout).trim()
    : JSON.stringify(output.exit);

describe("a program named without a folder", () => {
  test("is looked up on its PATH once for each PATH, whether run, piped or in a group, and again when PATH changes", async () => {
    const [first, second] = [await folder(), await folder()];
    await placed(first, "lamp", "first");
    await placed(second, "lamp", "second");
    const { asked, which } = counted();
    const processes = realProcesses(0, which, asTend);
    const runs = [
      await processes.run(command("lamp", first), null),
      await processes.run(command("lamp", first), null),
    ].map(said);
    const group = await processes.group(command("lamp", first));
    if (group.kind === "started") await group.group.wait();
    const piped = await processes.pipe(command("lamp", first));
    if (piped.kind === "started") await piped.piped.group.wait();
    const moved = said(await processes.run(command("lamp", second), null));

    expect([runs, group.kind, piped.kind, moved, asked]).toEqual([
      ["first", "first"],
      "started",
      "started",
      "second",
      [`lamp ${first}`, `lamp ${second}`],
    ]);
  });

  test("not found is looked up again at every start, so a program placed later runs, and one removed after it was found is refused as not found", async () => {
    const bin = await folder();
    const { asked, which } = counted();
    const processes = realProcesses(0, which, asTend);
    const missing = [
      await processes.run(command("shelf", bin), null),
      await processes.run(command("shelf", bin), null),
    ].map((one) => one.exit);
    await placed(bin, "shelf", "here");
    const found = said(await processes.run(command("shelf", bin), null));
    await rm(join(bin, "shelf"));
    const removed = (await processes.run(command("shelf", bin), null)).exit;
    const grouped = await processes.group(command("shelf", bin));

    const notFound: Exit = { kind: "not-started", why: "shelf: ENOENT" };
    expect([missing, found, removed, grouped, asked.length]).toEqual([
      [notFound, notFound],
      "here",
      notFound,
      { kind: "not-found", program: "shelf" },
      5,
    ]);
  });
});

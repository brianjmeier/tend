import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";

import { realWorld } from "../../../packages/world/src/real";
import { daemonArchive, PROGRAM } from "./index";

const PATH = process.env.PATH ?? "/usr/bin:/bin";
const CODE = ["code/roles/builder/index.ts", "code/toolkits/it's here.ts"];
const WRITTEN_LATER = new Date(Date.UTC(2031, 0, 2, 3, 4, 5));
const FOLDERS = [
  "linux-x64",
  "code",
  "code/roles",
  "code/roles/builder",
  "code/toolkits",
];

let root = "";

const tree = async (at: string): Promise<void> => {
  await mkdir(`${at}/linux-x64`, { recursive: true });
  await writeFile(`${at}/linux-x64/tend-daemon`, "a program");
  await chmod(`${at}/linux-x64/tend-daemon`, 0o700);
  for (const path of CODE) {
    await mkdir(`${at}/${path.slice(0, path.lastIndexOf("/"))}`, {
      recursive: true,
    });
    await writeFile(`${at}/${path}`, `the file ${path}`);
  }
};

const archived = async (
  at: string,
  code: readonly string[] = CODE,
): Promise<Uint8Array> => {
  const bytes = await daemonArchive(
    realWorld().files,
    at,
    "linux-x64",
    PROGRAM,
    code,
  );
  await writeFile(`${at}/linux-x64.tar.gz`, bytes);
  return bytes;
};

beforeAll(async () => {
  root = await mkdtemp(`${tmpdir()}/tend-archive-`);
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("the deterministic ustar archive builder", () => {
  test("the same files written at different times and with other modes make the same bytes", async () => {
    await tree(`${root}/one`);
    await tree(`${root}/two`);
    await Promise.all(
      ["linux-x64/tend-daemon", ...CODE, ...FOLDERS].map((path) =>
        utimes(`${root}/two/${path}`, WRITTEN_LATER, WRITTEN_LATER),
      ),
    );
    await chmod(`${root}/two/linux-x64/tend-daemon`, 0o755);
    const [one, two] = [
      await archived(`${root}/one`),
      await archived(`${root}/two`),
    ];
    expect([one.length > 0, Bun.hash(one) === Bun.hash(two)]).toEqual([
      true,
      true,
    ]);
  });

  test("it holds the program at its top and the code folder beside it, each with its fixed mode, owner and time, and unpacks cleanly with system tar", async () => {
    await archived(`${root}/one`);
    const listed = Bun.spawnSync(
      ["tar", "-tvzf", `${root}/one/linux-x64.tar.gz`],
      { env: { PATH, TZ: "UTC" } },
    ).stdout.toString();
    const rows = listed
      .trim()
      .split("\n")
      .map((line) => line.split(/\s+/));
    const names = rows.map((row) => {
      const gnu = (row[1] ?? "").includes("/");
      const owner = gnu ? row[1]!.split("/")[0]! : (row[2] ?? "");
      const name = row.slice(gnu ? 5 : 8).join(" ");
      return [row[0], owner, name];
    });
    expect(names).toEqual([
      ["-rwxr-xr-x", "root", "./tend-daemon"],
      ["drwxr-xr-x", "root", "./code/"],
      ["drwxr-xr-x", "root", "./code/roles/"],
      ["drwxr-xr-x", "root", "./code/roles/builder/"],
      ["-rw-r--r--", "root", "./code/roles/builder/index.ts"],
      ["drwxr-xr-x", "root", "./code/toolkits/"],
      ["-rw-r--r--", "root", "./code/toolkits/it's here.ts"],
    ]);
    expect(listed).toContain("1970");
    const unpacked = `${root}/unpacked`;
    await mkdir(unpacked, { recursive: true });
    const extracted = Bun.spawnSync(
      ["tar", "-xzf", `${root}/one/linux-x64.tar.gz`, "-C", unpacked],
      { env: { PATH } },
    );
    expect(extracted.exitCode).toBe(0);
    expect([
      await readFile(`${unpacked}/tend-daemon`, "utf8"),
      await readFile(`${unpacked}/code/toolkits/it's here.ts`, "utf8"),
    ]).toEqual(["a program", "the file code/toolkits/it's here.ts"]);
  });

  test("paths longer than 100 bytes and non-ASCII names round-trip cleanly through system tar", async () => {
    const deep = `code/${"segment/".repeat(20)}café-file.ts`;
    const at = `${root}/deep`;
    await mkdir(`${at}/linux-x64`, { recursive: true });
    await writeFile(`${at}/linux-x64/tend-daemon`, "bin");
    await mkdir(`${at}/${deep.slice(0, deep.lastIndexOf("/"))}`, {
      recursive: true,
    });
    await writeFile(`${at}/${deep}`, "deep content");
    await archived(at, [deep]);
    const unpacked = `${root}/deep-out`;
    await mkdir(unpacked, { recursive: true });
    const extracted = Bun.spawnSync(
      ["tar", "-xzf", `${at}/linux-x64.tar.gz`, "-C", unpacked],
      { env: { PATH } },
    );
    expect(extracted.exitCode).toBe(0);
    expect(await readFile(`${unpacked}/${deep}`, "utf8")).toBe("deep content");
  });
});

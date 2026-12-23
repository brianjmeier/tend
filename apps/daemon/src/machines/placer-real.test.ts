import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  chmod,
  link,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  symlink,
  utimes,
  writeFile,
} from "node:fs/promises";

import { daemonArchive, PROGRAM } from "../../../pack/src/index";
import { fakePipe } from "../../../../packages/pipe/src/fake";
import type { Pipe } from "../../../../packages/pipe/src/index";
import { sshPipe } from "../../../../packages/pipe/src/ssh";
import { standInSsh } from "../../../../packages/pipe/src/stand-in-ssh";
import { BuildId } from "../../../../packages/protocol/src/index";
import {
  shellWord,
  type MachineId,
} from "../../../../packages/world/src/index";
import { realWorld } from "../../../../packages/world/src/real";
import { ownPacked } from "./own";
import { PLACE_OWN, placer, type Ships } from "./placer";

const devbox = "devbox" as MachineId;
const BUILD = BuildId.spelled("home-1");
const world = realWorld();

let root = "";
let home = "";
let ships: Ships = { folder: "", build: BUILD, archives: [], from: null };
let handed = 0;

const sha256 = (bytes: Uint8Array): string =>
  new Bun.CryptoHasher("sha256").update(bytes).digest("hex");

const shellTo = (alias: string): Pipe => {
  const pipe = sshPipe(world, {
    ssh: `${root}/ssh`,
    host: () => alias,
    remote: [],
  });
  return {
    ...pipe,
    handFile: (machine, file, path, arrived, signal) => {
      handed++;
      return pipe.handFile!(machine, file, path, arrived, signal);
    },
    hand: (machine, bytes, path, signal) => {
      handed += 1;
      return pipe.hand(machine, bytes, path, signal);
    },
  };
};

const reported: string[] = [];

const SYS_PATH = process.env.PATH ?? "/usr/bin:/bin";
const BASH = Bun.which("bash") ?? "/bin/bash";

const placedWith = (with_: Ships, alias: string, own: readonly string[]) =>
  placer({
    files: world.files,
    ships: with_,
    shell: shellTo,
    lanes: () => () => fakePipe(),
    own: ownPacked(
      {
        ...world,
        env: {
          ...world.env,
          var: (name) => (name === "PATH" ? SYS_PATH : null),
        },
      },
      () => own,
    ),
    report: (what, error) => {
      reported.push(`${what}: ${String(error)}`);
    },
    local: null,
    cache: null,
    fetchArchive: null,
  })(devbox, alias);

const placed = (with_: Ships, alias: string) => placedWith(with_, alias, []);

const ready = (reached: ReturnType<typeof placed>) =>
  reached.ready(() => {}, new AbortController().signal);

const exists = (path: string): Promise<boolean> =>
  stat(path).then(
    () => true,
    () => false,
  );

const modeOf = async (path: string): Promise<number> =>
  (await stat(path)).mode & 0o777;

beforeAll(async () => {
  root = await mkdtemp("/tmp/tend-placer-");
  home = `${root}/it's here`;
  await mkdir(home);
  const at = `${root}/ships`;
  await mkdir(`${at}/linux-x64`, { recursive: true });
  await mkdir(`${at}/code/roles`, { recursive: true });
  await writeFile(`${at}/linux-x64/tend-daemon`, "#!/bin/sh\necho placed\n");
  await writeFile(`${at}/code/roles/one.ts`, "export default 1\n");
  const bytes = await daemonArchive(world.files, at, "linux-x64", PROGRAM, [
    "code/roles/one.ts",
  ]);
  await writeFile(`${at}/linux-x64.tar.gz`, bytes);
  ships = {
    folder: at,
    build: BUILD,
    archives: [
      {
        system: "linux-x64",
        path: "linux-x64.tar.gz",
        bytes: bytes.length,
        sha256: sha256(bytes),
      },
    ],
    from: null,
  };
  const as = (path: string): string =>
    `HOME=${shellWord(home)} PATH=${shellWord(path)} exec /bin/sh -c "$command"`;
  await mkdir(`${root}/linux`);
  await writeFile(
    `${root}/linux/uname`,
    "#!/bin/sh\nprintf 'Linux x86_64\\n'\n",
  );
  await chmod(`${root}/linux/uname`, 0o755);
  await mkdir(`${root}/mac`);
  await writeFile(`${root}/mac/uname`, "#!/bin/sh\nprintf 'Darwin arm64\\n'\n");
  await chmod(`${root}/mac/uname`, 0o755);
  const linux = (path: string): string => as(`${root}/linux:${path}`);
  const transfer = (send: string) => `case "$command" in
  *tend-hand*) cat > "${root}/received"; ${send} ;;
  *) ${linux(SYS_PATH)} ;;
esac`;
  const receive = `${linux(SYS_PATH)} < "${root}/received"`;
  await writeFile(
    `${root}/ssh`,
    standInSsh({
      "tend-sha256sum": linux(`/sbin:${SYS_PATH}`),
      "tend-shasum": linux(SYS_PATH),
      "tend-mac": as(`${root}/mac:${SYS_PATH}`),
      "tend-measure": transfer(receive),
      "tend-lost": transfer("exit 255"),
      "tend-cut": transfer(
        `head -c 31 "${root}/received" | ( ${linux(SYS_PATH)} )`,
      ),
      "tend-grow": transfer(
        `printf x >> "${home}/.local/lib/dev.tend/home-3.tar.gz.tend-handing"; ${receive}`,
      ),
    }),
  );
  await chmod(`${root}/ssh`, 0o755);
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("placing over the real ssh pipe, through a stand-in ssh, onto a home with a space and a quote in it", () => {
  const ROOT = (): string => `${home}/.local/lib/dev.tend`;

  test("the archive is handed, checked with sha256sum, unpacked owner-only, marked with its sha256, and nothing else is left beside the place", async () => {
    handed = 0;
    const answer = await ready(placed(ships, "tend-sha256sum"));
    const folder = `${ROOT()}/home-1`;
    expect(answer).toEqual({
      kind: "ready",
      far: {
        helper: [`${folder}/tend-daemon`, "helper"],
        daemon: [
          `${folder}/tend-daemon`,
          "--under",
          `${home}/.local/share/dev.tend`,
          "--worktrees",
          `${home}/tend-worktrees/dev.tend`,
          "--code",
          `${folder}/code`,
          "--own",
          `${folder}/own`,
        ],
        log: `${ROOT()}/daemon.log`,
      },
    });
    expect([
      handed,
      (await readdir(ROOT())).sort(),
      (await readdir(folder)).sort(),
    ]).toEqual([1, ["home-1"], ["code", "placed", "tend-daemon"]]);
    expect([
      await modeOf(`${folder}/tend-daemon`),
      await modeOf(`${folder}/code/roles/one.ts`),
      (await readFile(`${folder}/placed`, "utf8")).trim(),
    ]).toEqual([0o700, 0o600, ships.archives[0]!.sha256]);
    expect(Bun.spawnSync([`${folder}/tend-daemon`]).stdout.toString()).toBe(
      "placed\n",
    );
  });

  test("a place that already holds the build is sent nothing", async () => {
    handed = 0;
    expect([
      (await ready(placed(ships, "tend-sha256sum"))).kind,
      handed,
    ]).toEqual(["ready", 0]);
  });

  test("a machine with shasum and no sha256sum checks with shasum, and a place marked with another sha256 is placed again", async () => {
    await writeFile(`${ROOT()}/home-1/placed`, `${"0".repeat(64)}\n`);
    handed = 0;
    expect([
      (await ready(placed(ships, "tend-shasum"))).kind,
      handed,
      (await readFile(`${ROOT()}/home-1/placed`, "utf8")).trim(),
    ]).toEqual(["ready", 1, ships.archives[0]!.sha256]);
  });

  test("an archive whose sha256 does not match is refused there: the archive is removed and nothing is moved into place", async () => {
    const wrong: Ships = {
      ...ships,
      build: BuildId.spelled("home-2"),
      archives: [{ ...ships.archives[0]!, sha256: "f".repeat(64) }],
    };
    const answer = await ready(placed(wrong, "tend-sha256sum"));
    expect(answer.kind === "refused" ? answer.why : answer.kind).toContain(
      `where the machine you sit at sent ${"f".repeat(64)}`,
    );
    expect((await readdir(ROOT())).sort()).toEqual(["home-1"]);
  });

  test("once linked, every other build folder is removed and the log and Home's build are kept", async () => {
    await mkdir(`${ROOT()}/old-1/code`, { recursive: true });
    await mkdir(`${ROOT()}/it's old/code`, { recursive: true });
    await writeFile(`${ROOT()}/daemon.log`, "kept\n");
    await writeFile(`${ROOT()}/home-1.tar.gz.tend-handing`, "orphan");
    await writeFile(`${ROOT()}/other.tar.gz.tend-handing`, "other transfer");
    const reached = placed(ships, "tend-sha256sum");
    await ready(reached);
    expect(await reached.linked(new AbortController().signal)).toEqual({
      kind: "done",
    });
    expect([
      (await readdir(ROOT())).sort(),
      await exists(`${ROOT()}/home-1/tend-daemon`),
    ]).toEqual([["daemon.log", "home-1", "other.tar.gz.tend-handing"], true]);
  });

  test("a confirmed link sweeps stale Tend transfers and temporary copies, leaving live and unrelated paths alone", async () => {
    const base = "0.0.19+012345abcdef.tar.gz.tend-handing";
    const fresh = "0.0.21+123456abcdef.tar.gz.tend-handing";
    const untouched = [
      "other.tar.gz.tend-handing",
      "0.0.19+012345abcdef.tar.gz",
      "0.0.19+012345abcdeg.tar.gz.tend-handing",
      "0.0.19+012345abcdef0.tar.gz.tend-handing",
      base + ".backup",
      base + ".a12b3456789",
      base + ".xx.zz123",
      "home-1.tar.gz.tend-handing.xx.zz123",
      "01.2.3+012345abcdef.tar.gz.tend-handing",
      "0.0.19+012345abcdef.tar.gz.tend-handing.X!123456",
      "unrelated\n" + base,
    ];
    const removed = [
      base,
      base + ".aB12eX34",
      "home-1.tar.gz.tend-handing.xL12yX45",
    ];
    const recent = [fresh, fresh + ".AbcDef09"];
    for (const file of [...removed, ...untouched, ...recent]) {
      const path = `${ROOT()}/${file}`;
      await writeFile(path, "waiting");
      if (!recent.includes(file)) await utimes(path, 0, 0);
    }
    const directory = `${ROOT()}/${base}.Dir00001`;
    await mkdir(directory);
    await writeFile(directory + "/mine", "mine");
    const link = `${ROOT()}/${base}.Symlink9`;
    await symlink(`${ROOT()}/daemon.log`, link);
    const folderLink = `${ROOT()}/${base}.Link0000`;
    await symlink(`${ROOT()}/home-1`, folderLink);
    const reached = placed(ships, "tend-sha256sum");
    expect((await ready(reached)).kind).toBe("ready");
    expect((await reached.linked(new AbortController().signal)).kind).toBe(
      "done",
    );
    const names = await readdir(ROOT());
    for (const file of removed) expect(names).not.toContain(file);
    for (const file of [...untouched, ...recent])
      expect(await readFile(`${ROOT()}/${file}`, "utf8")).toBe("waiting");
    expect(await readFile(directory + "/mine", "utf8")).toBe("mine");
    expect(await exists(link)).toBe(true);
    expect(await exists(folderLink)).toBe(true);
  });

  test("a short archive transfer stays private and a retry sends only the tail, even after restarting Home", async () => {
    const held = { ...ships, build: BuildId.spelled("home-3") };
    const send = () => ready(placed(held, "tend-measure"));
    const path = `${ROOT()}/home-3.tar.gz`;
    const partial = path + ".tend-handing";
    const size = ships.archives[0]!.bytes;
    const first = await ready(placed(held, "tend-cut"));
    expect(first.kind === "refused" && first.why).toContain(
      `31 of ${size} bytes`,
    );
    expect(await exists(path)).toBe(false);
    expect((await stat(partial)).size).toBe(31);
    expect(await modeOf(partial)).toBe(0o600);
    const changed = await ready(placed(held, "tend-grow"));
    expect(changed.kind === "refused" && changed.why).toContain("changed");
    expect(await exists(`${ROOT()}/home-3`)).toBe(false);
    const archive = await readFile(`${ships.folder}/linux-x64.tar.gz`);
    await writeFile(partial, archive.subarray(0, 31));
    expect((await send()).kind).toBe("ready");
    expect(await readFile(`${root}/received`)).toEqual(archive.subarray(31));
    expect(await exists(partial)).toBe(false);
  });

  test("an untrusted prefix cannot install a damaged peer, and retrying a rejected archive starts fresh", async () => {
    const held = { ...ships, build: BuildId.spelled("home-4") };
    const send = () => ready(placed(held, "tend-measure"));
    const lost = await ready(placed(held, "tend-lost"));
    expect(lost.kind === "refused" && lost.why).toContain(
      "SSH transfer of the Tend archive to devbox",
    );
    const partial = `${ROOT()}/home-4.tar.gz.tend-handing`;
    await writeFile(partial, "wrong");
    const answer = await send();
    expect(answer.kind === "refused" && answer.why).toContain("sha256");
    expect(await exists(partial)).toBe(false);
    expect(await exists(`${ROOT()}/home-4`)).toBe(false);
    expect((await send()).kind).toBe("ready");
    expect((await stat(`${root}/received`)).size).toBe(
      ships.archives[0]!.bytes,
    );
  });

  test("a complete partial uses no more payload while an oversized partial and a link start fresh", async () => {
    const bytes = await readFile(`${ships.folder}/linux-x64.tar.gz`);
    const other = `${root}/must-not-change`;
    await writeFile(other, "existing");
    for (const mode of ["complete", "oversize", "link"] as const) {
      const partial = `${ROOT()}/${mode}.tar.gz.tend-handing`;
      if (mode === "link") await symlink(other, partial);
      else
        await writeFile(
          partial,
          mode === "complete" ? bytes : Buffer.concat([bytes, bytes]),
        );
      const held = { ...ships, build: BuildId.spelled(mode) };
      expect((await ready(placed(held, "tend-measure"))).kind).toBe("ready");
      expect((await stat(`${root}/received`)).size).toBe(
        mode === "complete" ? 0 : bytes.length,
      );
      expect(await exists(partial)).toBe(false);
    }
    expect(await readFile(other, "utf8")).toBe("existing");
  });

  test("your folder is packed by the real tar, handed and unpacked owner-only beside the build with all but the skipped files, named by a pointer that says where it came from, and is handed again into a folder of its own only once it changes, the one before kept until the next", async () => {
    const own = `${root}/your code`;
    await mkdir(`${own}/toolkits/greeting`, { recursive: true });
    await mkdir(`${own}/.git`, { recursive: true });
    await mkdir(`${own}/node_modules/left`, { recursive: true });
    await writeFile(`${own}/toolkits/greeting/index.ts`, "export default 1\n");
    await writeFile(
      `${own}/toolkits/greeting/it's words.ts`,
      "export const words = 1\n",
    );
    await writeFile(`${own}/.git/HEAD`, "ref: main\n");
    await writeFile(
      `${own}/node_modules/left/index.js`,
      "module.exports = 1\n",
    );
    const at = `${ROOT()}/home-1/own`;
    reported.length = 0;
    handed = 0;
    const reached = placedWith(ships, "tend-sha256sum", [own]);
    const answer = await ready(reached);
    expect(
      answer.kind === "ready" ? answer.far.daemon.slice(-2) : answer,
    ).toEqual(["--own", at]);
    const pointer = async (): Promise<readonly string[]> =>
      (await readFile(`${at}/handed`, "utf8")).split("\n");
    const first = (await pointer())[0] ?? "";
    expect([
      handed,
      reported,
      (await readdir(at, { recursive: true })).sort(),
      (await readdir(`${ROOT()}/home-1`)).sort(),
    ]).toEqual([
      1,
      [],
      [
        first,
        `${first}/toolkits`,
        `${first}/toolkits/greeting`,
        `${first}/toolkits/greeting/index.ts`,
        `${first}/toolkits/greeting/it's words.ts`,
        "handed",
      ].sort(),
      ["code", "own", "placed", "tend-daemon"],
    ]);
    expect(await pointer()).toEqual([
      expect.stringMatching(/^[A-Za-z0-9]{10}$/),
      expect.stringMatching(/^[0-9a-f]{64}$/),
      own,
      "",
    ]);
    expect([
      await readFile(`${at}/${first}/toolkits/greeting/it's words.ts`, "utf8"),
      await modeOf(`${at}/${first}/toolkits/greeting/index.ts`),
      await modeOf(at),
      await modeOf(`${at}/${first}`),
      await modeOf(`${at}/handed`),
    ]).toEqual(["export const words = 1\n", 0o600, 0o700, 0o700, 0o600]);
    expect([
      await reached.handOwn(new AbortController().signal),
      handed,
    ]).toEqual([{ kind: "done" }, 1]);
    await writeFile(`${own}/toolkits/greeting/index.ts`, "export default 2\n");
    expect([
      await reached.handOwn(new AbortController().signal),
      handed,
    ]).toEqual([{ kind: "done" }, 2]);
    const second = (await pointer())[0] ?? "";
    expect([
      second === first,
      await readFile(`${at}/${second}/toolkits/greeting/index.ts`, "utf8"),
    ]).toEqual([false, "export default 2\n"]);
    expect([
      (await readdir(`${ROOT()}/home-1`)).sort(),
      (await readdir(at)).sort(),
      reported,
    ]).toEqual([
      ["code", "own", "placed", "tend-daemon"],
      [first, second, "handed"].sort(),
      [],
    ]);
    await writeFile(`${own}/toolkits/greeting/index.ts`, "export default 3\n");
    expect([
      await reached.handOwn(new AbortController().signal),
      (await readdir(at)).sort(),
    ]).toEqual([
      { kind: "done" },
      [second, (await pointer())[0] ?? "", "handed"].sort(),
    ]);
  });

  test("only what is inside your folder travels: a link to a file or a folder outside it is left out and named, a link to a file inside it travels as that file, and no dot name or node_modules at any depth travels", async () => {
    const own = `${root}/yours, linked`;
    const outside = `${root}/outside`;
    await mkdir(`${own}/toolkits/greeting/sub/.hidden`, { recursive: true });
    await mkdir(`${own}/toolkits/greeting/node_modules/left`, {
      recursive: true,
    });
    await mkdir(`${outside}/folder`, { recursive: true });
    await writeFile(`${outside}/key`, "a key from the home folder\n");
    await writeFile(`${outside}/folder/index.ts`, "export default 'outside'\n");
    await writeFile(`${own}/.env`, "TOKEN=1\n");
    await writeFile(`${own}/toolkits/greeting/index.ts`, "export default 1\n");
    await writeFile(`${own}/toolkits/greeting/sub/.secret`, "s\n");
    await writeFile(`${own}/toolkits/greeting/sub/.hidden/index.ts`, "s\n");
    await writeFile(
      `${own}/toolkits/greeting/node_modules/left/index.js`,
      "n\n",
    );
    await writeFile(`${own}/toolkits/greeting/-a 'b' $(c);\nd.ts`, "odd\n");
    await symlink(`${outside}/key`, `${own}/toolkits/greeting/key.ts`);
    await symlink(`${outside}/folder`, `${own}/toolkits/greeting/folder`);
    await symlink("index.ts", `${own}/toolkits/greeting/same.ts`);
    await link(
      `${own}/toolkits/greeting/index.ts`,
      `${own}/toolkits/greeting/hard.ts`,
    );
    const at = `${ROOT()}/home-1/own`;
    reported.length = 0;
    const answer = await ready(placedWith(ships, "tend-sha256sum", [own]));
    expect(
      answer.kind === "ready" ? answer.far.daemon.slice(-2) : answer,
    ).toEqual(["--own", at]);
    const slot = `${at}/${(await readFile(`${at}/handed`, "utf8")).split("\n")[0]}`;
    expect((await readdir(slot, { recursive: true })).sort()).toEqual([
      "toolkits",
      "toolkits/greeting",
      "toolkits/greeting/-a 'b' $(c);\nd.ts",
      "toolkits/greeting/hard.ts",
      "toolkits/greeting/index.ts",
      "toolkits/greeting/same.ts",
    ]);
    expect([
      await readFile(`${slot}/toolkits/greeting/same.ts`, "utf8"),
      await readFile(`${slot}/toolkits/greeting/hard.ts`, "utf8"),
      await readFile(`${slot}/toolkits/greeting/-a 'b' $(c);\nd.ts`, "utf8"),
    ]).toEqual(["export default 1\n", "export default 1\n", "odd\n"]);
    expect(reported).toEqual([
      `your folder was put on devbox without what it links to outside itself: Error: your folder ${own} links to toolkits/greeting/folder, toolkits/greeting/key.ts outside itself, and only what is inside it is handed to another machine`,
    ]);
  });

  test("this Mac, asked as it is, is refused for want of a macOS archive, naming its system", async () => {
    const answer = await ready(placed(ships, "tend-mac"));
    expect(answer).toEqual({
      kind: "refused",
      why: "devbox runs Darwin arm64, and the machine you sit at has Tend for linux-x64 only",
    });
  });
});

describe("the far side swapping your folder, run by bash with a look at the place before every command", () => {
  const LOOK = `look() {
  if [ -f "$LOOK_AT/handed" ]; then
    (cd "$LOOK_AT/$(head -n 1 "$LOOK_AT/handed")" && find . -type f | LC_ALL=C sort | while IFS= read -r p; do printf '%s=%s;' "$p" "$(cat "$p")"; done)
  else
    printf 'nothing'
  fi
  printf '\\n'
} >> "$LOOK_LOG"
trap look DEBUG EXIT
`;

  const archiveOf = async (
    name: string,
    files: Readonly<Record<string, string>>,
  ): Promise<{
    readonly path: string;
    readonly sha256: string;
    readonly seen: string;
  }> => {
    const from = `${root}/swap-${name}`;
    for (const [path, text] of Object.entries(files)) {
      await mkdir(`${from}/${path.split("/").slice(0, -1).join("/")}`, {
        recursive: true,
      });
      await writeFile(`${from}/${path}`, text);
    }
    const path = `${root}/swap-${name}.tar.gz`;
    expect(Bun.spawnSync(["tar", "-czf", path, "-C", from, "."]).exitCode).toBe(
      0,
    );
    const seen = Object.entries(files)
      .map(([file, text]) => `./${file}=${text};`)
      .sort()
      .join("");
    return { path, sha256: sha256(new Uint8Array(await readFile(path))), seen };
  };

  test("at every step between the commands the place holds the whole old folder or the whole new one, never a part of either", async () => {
    const place = `${root}/swap-place`;
    const log = `${root}/swap-look`;
    const old = await archiveOf("old", {
      "toolkits/greeting/index.ts": "old one",
      "toolkits/greeting/words.ts": "old two",
      "roles/greeter.ts": "old three",
    });
    const now = await archiveOf("new", {
      "toolkits/greeting/index.ts": "new one",
      "toolkits/other/index.ts": "new two",
    });
    const swap = (archive: {
      readonly path: string;
      readonly sha256: string;
    }) =>
      Bun.spawnSync(
        [
          BASH,
          "-c",
          `${LOOK}${PLACE_OWN}`,
          "swap",
          archive.path,
          archive.sha256,
          place,
          "/yours",
        ],
        { env: { PATH: SYS_PATH, LOOK_AT: place, LOOK_LOG: log } },
      );
    expect(swap(old).exitCode).toBe(0);
    await writeFile(log, "");
    expect(swap(now).exitCode).toBe(0);
    const looks = (await readFile(log, "utf8")).split("\n").slice(0, -1);
    expect([
      looks.length > 8,
      looks[0],
      looks.at(-1),
      looks.filter((look) => look !== old.seen && look !== now.seen),
    ]).toEqual([true, old.seen, now.seen, []]);
  });
});

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  chmod,
  link,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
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
import {
  BuildId,
  type MachineStart,
} from "../../../../packages/protocol/src/index";
import {
  shellWord,
  type MachineId,
  type Timers,
} from "../../../../packages/world/src/index";
import { realWorld } from "../../../../packages/world/src/real";
import { NOTHING_RUNNING } from "../../../helper/src/stop";
import { ownPacked } from "./own";
import { stopScript } from "./stop";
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
const noted: string[] = [];

const HURRIED: Timers = {
  ...world.clock,
  setTimeout: (run, ms) => world.clock.setTimeout(run, ms / 10_000),
};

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
    log: ({ words }) => noted.push(words),
    clock: HURRIED,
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
      "tend-fetch": `CURL_CA_BUNDLE="${root}/page.crt" ${linux(SYS_PATH)}`,
      "tend-no-curl": linux(`${root}/no-curl`),
      "tend-cut-off": linux(`${root}/cut-off:${SYS_PATH}`),
      "tend-full": linux(`${root}/full:${SYS_PATH}`),
      "tend-little": linux(`${root}/little:${SYS_PATH}`),
      "tend-lands-once": linux(`${root}/lands-once:${SYS_PATH}`),
      "tend-lands-always": linux(`${root}/lands-always:${SYS_PATH}`),
      "tend-drops-once": `case "$command" in
  *tend-hand*) : > "${root}/uploaded" ;;
  *) if [ -e "${root}/uploaded" ] && [ ! -e "${root}/dropped" ]; then : > "${root}/dropped"; exit 255; fi ;;
esac
${linux(SYS_PATH)}`,
      "tend-endless": linux(`${root}/endless:${SYS_PATH}`),
      "tend-fills": linux(`${root}/fills:${SYS_PATH}`),
      "tend-shasum": linux(SYS_PATH),
      "tend-mac": as(`${root}/mac:${SYS_PATH}`),
      "tend-measure": transfer(receive),
      "tend-lost": transfer("exit 255"),
      "tend-trickle": transfer(
        `( head -c 31 "${root}/received"; until [ -e "${root}/counted" ]; do /bin/sleep 0.02; done; tail -c +32 "${root}/received" ) | ( ${linux(`${root}/quick:${SYS_PATH}`)} )`,
      ),
      "tend-cut": transfer(
        `head -c 31 "${root}/received" | ( ${linux(SYS_PATH)} )`,
      ),
      "tend-grow": transfer(
        `printf x >> "${home}/.local/lib/dev.tend/home-3.tar.gz.tend-handing"; ${receive}`,
      ),
    }),
  );
  await chmod(`${root}/ssh`, 0o755);
  const made = Bun.spawnSync([
    "openssl",
    ...["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1"],
    ...["-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost"],
    ...["-keyout", `${root}/page.key`, "-out", `${root}/page.crt`],
  ]);
  if (!made.success) throw new Error(made.stderr.toString());
  const stub = async (
    name: string,
    files: Readonly<Record<string, string>>,
  ) => {
    await mkdir(`${root}/${name}`);
    for (const [file, body] of Object.entries(files))
      await writeFile(`${root}/${name}/${file}`, `#!/bin/sh\n${body}\n`, {
        mode: 0o755,
      });
  };
  await stub("no-curl", {});
  for (const name of [
    ...["awk", "cat", "df", "find", "grep", "gzip", "head", "mkdir", "mktemp"],
    ...["mv", "perl", "rm", "sha256sum", "shasum", "sleep", "tar", "wc"],
  ]) {
    const found = Bun.which(name, { PATH: SYS_PATH });
    if (found !== null) await symlink(found, `${root}/no-curl/${name}`);
  }
  const into = `while [ "$1" != -o ]; do shift; done`;
  await stub("cut-off", {
    curl: `${into}; head -c 31 "${at}/linux-x64.tar.gz" > "$2"; echo 'Operation too slow' >&2; exit 28`,
  });
  // The rest of the archive follows only once its first 31 bytes were counted.
  await stub("quick", {
    sleep: `[ ! -e "${root}/counted" ] && exec /bin/sleep 0.02`,
    wc: `n=$(${Bun.which("wc", { PATH: SYS_PATH })} "$@"); echo "$n"; if [ "$n" -eq 31 ]; then : > "${root}/counted"; fi`,
  });
  await stub("full", { curl: "echo 'Failure writing output' >&2; exit 23" });
  // Your folder lands in the build's place just before the build is moved there.
  const lands = (when: string) => ({
    mv: `for to; do :; done
case "$to" in */lands-once | */lands-always) if ${when}; then mkdir -p "$to/own"; : > "${root}/landed"; fi ;; esac
exec ${Bun.which("mv", { PATH: SYS_PATH })} "$@"`,
  });
  await stub("lands-once", lands(`[ ! -e "${root}/landed" ]`));
  await stub("lands-always", lands("true"));
  await stub("endless", {
    curl: `${into}; head -c 1000000 /dev/zero > "$2"; wc -c < "$2" > "${root}/wrote"`,
  });
  await stub("fills", {
    tar: 'for n in 1 2 3 4 5; do echo "tar: file $n: Cannot write: No space left on device" >&2; done; exit 2',
  });
  await stub("little", {
    df: '[ -d "$2" ] || exit 1; case "$2" in */dev.tend) ;; *) exit 1 ;; esac; printf \'Filesystem 1024-blocks Used Available Capacity Mounted on\\n/dev/a b 900 900 0 100%% /home\\n\'',
  });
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
      "other.tar.gz",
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
      "0.0.19+012345abcdef.tar.gz",
      base + ".aB12eX34",
      "home-1.tar.gz.tend-handing.xL12yX45",
    ];
    const recent = [fresh, fresh + ".AbcDef09", "0.0.21+123456abcdef.tar.gz"];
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

  test("while the archive is on its way, how much of it is there is said", async () => {
    const steps: MachineStart[] = [];
    const held = { ...ships, build: BuildId.spelled("trickle") };
    const answer = await placed(held, "tend-trickle").ready(
      (start) => steps.push(start),
      new AbortController().signal,
    );
    expect(answer.kind).toBe("ready");
    expect(steps).toContainEqual({
      kind: "placing",
      build: held.build,
      step: { kind: "sending", arrived: 31, bytes: ships.archives[0]!.bytes },
    });
  });

  test("a link that drops once the whole archive is there, before it is unpacked, has nothing sent again", async () => {
    const held = { ...ships, build: BuildId.spelled("dropped") };
    handed = 0;
    expect((await ready(placed(held, "tend-drops-once"))).kind).toBe("ready");
    expect(await exists(`${root}/dropped`)).toBe(true);
    expect(handed).toBe(1);
    expect(
      (await readdir(ROOT())).filter((name) => name.startsWith("dropped")),
    ).toEqual(["dropped"]);
  });

  test("a whole archive left there that is not this build is thrown away, and the build is sent", async () => {
    const held = { ...ships, build: BuildId.spelled("left") };
    await writeFile(`${ROOT()}/left.tar.gz`, "another build");
    handed = 0;
    expect((await ready(placed(held, "tend-sha256sum"))).kind).toBe("ready");
    expect(handed).toBe(1);
    expect(await exists(`${ROOT()}/left.tar.gz`)).toBe(false);
  });

  test("Stop reaches the daemon there through whichever build is there, and with none there nothing runs", async () => {
    const newer = placed(
      { ...ships, build: BuildId.spelled("never-placed") },
      "tend-sha256sum",
    );
    const signal = new AbortController().signal;
    const read = await newer.stopping(signal);
    if (read.kind === "refused") throw new Error(read.why);
    const stop = async () => {
      const ran = await newer.pipe.run(
        devbox,
        stopScript(read.stopper, { kind: "ask" }),
        signal,
      );
      return ran.kind === "ran"
        ? new TextDecoder().decode(ran.output.stdout).trim()
        : ran.kind;
    };
    expect(await stop()).toBe("placed");
    const unpacking = `${ROOT()}/0.0.0+012345abcdef.unpacking.aBcD1234`;
    await mkdir(unpacking);
    await writeFile(`${unpacking}/tend-daemon`, "#!/bin/sh\necho half\n", {
      mode: 0o755,
    });
    expect(await stop()).toBe("placed");
    await rm(unpacking, { recursive: true });
    await rename(ROOT(), `${ROOT()}.aside`);
    expect(await stop()).toBe(NOTHING_RUNNING);
    await rename(`${ROOT()}.aside`, ROOT());
  });

  test("an untrusted prefix cannot install a damaged peer: the archive is rejected there and sent again whole", async () => {
    const held = { ...ships, build: BuildId.spelled("home-4") };
    const send = () => ready(placed(held, "tend-measure"));
    const lost = await ready(placed(held, "tend-lost"));
    expect(lost.kind === "refused" && lost.why).toContain(
      "the link to devbox keeps stopping",
    );
    const partial = `${ROOT()}/home-4.tar.gz.tend-handing`;
    await writeFile(partial, "wrong");
    handed = 0;
    expect((await send()).kind).toBe("ready");
    expect(handed).toBe(2);
    expect(await exists(partial)).toBe(false);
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
      expect(await ready(placed(held, "tend-measure"))).toMatchObject({
        kind: "ready",
      });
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

describe("a machine downloading a released build by itself", () => {
  const ROOT = (): string => `${home}/.local/lib/dev.tend`;
  let page: Bun.Server<undefined>;
  let archive: Uint8Array<ArrayBuffer> = new Uint8Array();
  let served: (path: string) => Response = () => new Response();
  let asked: { readonly path: string; readonly signedIn: boolean }[] = [];

  beforeAll(async () => {
    archive = new Uint8Array(
      await readFile(`${ships.folder}/linux-x64.tar.gz`),
    );
    page = Bun.serve({
      hostname: "localhost",
      port: 0,
      tls: {
        key: Bun.file(`${root}/page.key`),
        cert: Bun.file(`${root}/page.crt`),
      },
      fetch: (request) => {
        const { pathname } = new URL(request.url);
        asked.push({
          path: pathname,
          signedIn: request.headers.has("authorization"),
        });
        return served(pathname);
      },
    });
  });

  afterAll(async () => {
    await page.stop(true);
  });

  const released = (build: string, tag: string): Ships => ({
    ...ships,
    build: BuildId.spelled(build),
    from: `https://localhost:${page.port}/${tag}`,
  });

  const tried = async (from: Ships, alias: string) => {
    handed = 0;
    asked = [];
    noted.length = 0;
    const answer = await ready(placed(from, alias));
    return {
      answer: answer.kind === "refused" ? answer.why : answer.kind,
      handed,
      asked: asked.map((one) => one.path),
      left: (await readdir(ROOT())).filter((name) =>
        name.startsWith(from.build),
      ),
    };
  };

  test("takes it from the release's page, checks it, and is sent nothing; no sign-in goes with the request", async () => {
    await writeFile(`${home}/.curlrc`, 'user = "me:secret"\n');
    served = () => new Response(archive);
    expect(await tried(released("fetch-1", "v1"), "tend-fetch")).toEqual({
      answer: "ready",
      handed: 0,
      asked: ["/v1/linux-x64.tar.gz"],
      left: ["fetch-1"],
    });
    expect(asked.map((one) => one.signedIn)).toEqual([false]);
    expect(
      Bun.spawnSync([`${ROOT()}/fetch-1/tend-daemon`]).stdout.toString(),
    ).toBe("placed\n");
    await rm(`${home}/.curlrc`);
  });

  test("a candidate whose page is gone comes from the release it became", async () => {
    served = (path) =>
      path.startsWith("/candidate-")
        ? new Response(null, { status: 404 })
        : new Response(archive);
    const build = "0.0.26+872.ab12cd34.0123456789ab";
    expect(
      await tried(released(build, "candidate-ab12cd34"), "tend-fetch"),
    ).toEqual({
      answer: "ready",
      handed: 0,
      asked: [
        "/candidate-ab12cd34/linux-x64.tar.gz",
        "/v0.0.26/linux-x64.tar.gz",
      ],
      left: [build],
    });
  });

  test.each([
    ["other bytes", () => new Response(archive.slice().reverse()), "sha256"],
    [
      "more than it lists",
      () => new Response(Buffer.concat([archive, archive])),
      "size",
    ],
    ["an error", () => new Response(null, { status: 500 }), "500"],
    [
      "a plain address",
      () => Response.redirect("http://localhost:1/linux-x64.tar.gz"),
      "http",
    ],
  ])(
    "a page that answers with %s has nothing unpacked from it, and the build is sent from here",
    async (what, answers, why) => {
      served = answers;
      const build = `bad-${what.length}`;
      expect(await tried(released(build, "v1"), "tend-fetch")).toMatchObject({
        answer: "ready",
        handed: 1,
        left: [build],
      });
      expect(noted[0]).toContain("devbox did not download Tend itself");
      expect(noted[0]?.toLowerCase()).toContain(why);
    },
  );

  test("a machine that does not trust the page, or has no curl, is sent the build from here", async () => {
    served = () => new Response(archive);
    for (const [build, alias] of [
      ["untrusted", "tend-shasum"],
      ["no-curl", "tend-no-curl"],
    ] as const)
      expect(await tried(released(build, "v1"), alias)).toEqual({
        answer: "ready",
        handed: 1,
        asked: [],
        left: [build],
      });
    expect(noted[0]).toContain("it has no curl");
  });

  test("a download that got too slow is given up, and the upload goes on from what it brought", async () => {
    const reached = placedWith(released("slow", "v1"), "tend-cut-off", []);
    const steps: MachineStart[] = [];
    const answer = await reached.ready(
      (start) => steps.push(start),
      new AbortController().signal,
    );
    expect(answer.kind).toBe("ready");
    expect(
      steps.map((start) => (start.kind === "placing" ? start.step : start)),
    ).toEqual([
      { kind: "preparing" },
      { kind: "fetching" },
      { kind: "preparing" },
      { kind: "sending", arrived: 31, bytes: archive.length },
    ]);
    expect(
      (await readdir(ROOT())).filter((name) => name.startsWith("slow")),
    ).toEqual(["slow"]);
  });

  test("a machine whose curl may not write there still gets its archive from here", async () => {
    const denied = await tried(released("full", "v1"), "tend-full");
    expect([denied.answer, denied.handed]).toEqual(["ready", 1]);
  });

  test("a disk that is too full to begin is said, with nothing sent and nothing left", async () => {
    const little = await tried(released("little", "v1"), "tend-little");
    expect([little.answer, little.handed, little.left]).toEqual([
      expect.stringContaining("free some space on devbox"),
      0,
      [],
    ]);
  });

  test("a page that never ends cannot fill the disk, whatever its curl does", async () => {
    expect(
      await tried(released("endless", "v1"), "tend-endless"),
    ).toMatchObject({ answer: "ready", handed: 1, left: ["endless"] });
    const wrote = Number(await readFile(`${root}/wrote`, "utf8"));
    expect(wrote).toBeLessThanOrEqual(2 * archive.length + 1024);
  });

  test("a disk that fills up while the build is unpacked is said in one line, and nothing is left", async () => {
    expect(
      await tried({ ...ships, build: BuildId.spelled("fills") }, "tend-fills"),
    ).toEqual({
      answer:
        "Tend could not be put on devbox: its disk is full: free some space there",
      handed: 1,
      asked: [],
      left: [],
    });
  });

  test("your folder landing just as the build is swapped in never leaves a place without its program said to be ready", async () => {
    const once = await tried(
      { ...ships, build: BuildId.spelled("lands-once") },
      "tend-lands-once",
    );
    expect([once.answer, once.left]).toEqual(["ready", ["lands-once"]]);
    expect(await exists(`${ROOT()}/lands-once/tend-daemon`)).toBe(true);
    const always = await tried(
      { ...ships, build: BuildId.spelled("lands-always") },
      "tend-lands-always",
    );
    expect(always.answer).toContain("something else kept writing");
  });

  test("two links putting the same build there at once both end with it, whole", async () => {
    served = () => new Response(archive);
    const from = released("twice", "v1");
    const answers = await Promise.all(
      Array.from({ length: 4 }, () => ready(placed(from, "tend-fetch"))),
    );
    expect(
      answers.map((answer) =>
        answer.kind === "refused" ? answer.why : answer.kind,
      ),
    ).toEqual(answers.map(() => "ready"));
    expect(
      (await readdir(ROOT())).filter((name) => name.startsWith("twice")),
    ).toEqual(["twice"]);
    expect((await readdir(`${ROOT()}/twice`)).sort()).toEqual([
      "code",
      "placed",
      "tend-daemon",
    ]);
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

import { describe, expect, test } from "bun:test";

import {
  AGREE_CIPHER_BYTES,
  AGREE_PUBLIC_BYTES,
  CPACE_SHARE_BYTES,
  DatabaseError,
  ERRORS_KEPT,
  FileError,
  KEY_SECRET_BYTES,
  KILLED,
  SIGNATURE_BYTES,
  SIGN_PUBLIC_BYTES,
  command,
  groupIdText,
  hexOf,
  parseGroupId,
  sleep,
  succeeded,
  type Clock,
  type Cryptography,
  type Databases,
  type Env,
  type FileErrorKind,
  type Files,
  type Gauges,
  type Group,
  type GroupId,
  type Http,
  type HttpAnswer,
  type Ids,
  type LineHeard,
  type Lines,
  type StoppableLines,
  type Lock,
  type Piped,
  type Processes,
  type Random,
  type Sockets,
  type Terminal,
  type Wire,
} from "./index";
import { listWithHints } from "./listing";

const STEP = 20;
const A_DAY_S = 24 * 60 * 60;

const text = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);
const bytes = (words: string): Uint8Array => new TextEncoder().encode(words);

const settled = async (promise: Promise<unknown>): Promise<boolean> => {
  let done = false;
  void promise.then(
    () => {
      done = true;
    },
    () => {
      done = true;
    },
  );
  await Promise.resolve();
  await Promise.resolve();
  return done;
};

export type TimeSubject = {
  readonly clock: Clock;
  pass(ms: number): Promise<void>;
};

export const timeContract = (
  adapter: string,
  make: () => TimeSubject,
): void => {
  describe(`${adapter} time`, () => {
    test("the clock moves with the time that passes and never runs backwards", async () => {
      const { clock, pass } = make();
      const [start, wall] = [clock.monotonic(), clock.now()];
      await pass(STEP);
      expect(clock.monotonic() - start).toBeGreaterThanOrEqual(STEP);
      expect(clock.now()).toBeGreaterThanOrEqual(wall);
    });

    test("a sleep of no time resolves without time passing", async () => {
      const { clock } = make();
      expect(await settled(sleep(clock, 0, null))).toBe(true);
    });

    test("a later sleep resolves only once that much time has passed", async () => {
      const { clock, pass } = make();
      const start = clock.monotonic();
      const later = sleep(clock, STEP, null);
      expect(await settled(later)).toBe(false);
      await pass(STEP);
      await later;
      expect(clock.monotonic() - start).toBeGreaterThanOrEqual(STEP);
    });

    test("timers due within one passage run soonest first", async () => {
      const { clock, pass } = make();
      const ran: string[] = [];
      clock.setTimeout(() => ran.push("late"), STEP * 2);
      clock.setTimeout(() => ran.push("soon"), STEP);
      await pass(STEP * 2);
      expect(ran).toEqual(["soon", "late"]);
    });

    test("a timer longer than the platform holds in one go does not run early", async () => {
      const { clock, pass } = make();
      const ran: string[] = [];
      const handle = clock.setTimeout(() => ran.push("early"), 2 ** 31);
      await pass(STEP * 2);
      clock.clearTimeout(handle);
      expect(ran).toEqual([]);
    });

    test("clearing a timer that was never set does nothing", () => {
      const { clock } = make();
      expect(() => clock.clearTimeout(undefined)).not.toThrow();
    });

    test("a cleared timer never runs", async () => {
      const { clock, pass } = make();
      const ran: string[] = [];
      const handle = clock.setTimeout(() => ran.push("cleared"), STEP);
      clock.clearTimeout(handle);
      await pass(STEP * 2);
      expect(ran).toEqual([]);
    });

    test("an aborted sleep rejects with its reason, and one aborted before it starts rejects at once", async () => {
      const { clock } = make();
      const before = new AbortController();
      before.abort("gone already");
      await expect(sleep(clock, STEP, before.signal)).rejects.toBe(
        "gone already",
      );
      const during = new AbortController();
      const sleeping = sleep(clock, STEP * 50, during.signal);
      during.abort("no longer wanted");
      await expect(sleeping).rejects.toBe("no longer wanted");
    });
  });
};

export const idsContract = (adapter: string, make: () => Ids): void => {
  describe(`${adapter} ids`, () => {
    test("every id minted is new", () => {
      const ids = make();
      expect(new Set(Array.from({ length: 100 }, () => ids.mint())).size).toBe(
        100,
      );
    });
  });
};

const DRAW = 33;

export const randomContract = (adapter: string, make: () => Random): void => {
  describe(`${adapter} random`, () => {
    test("a draw fills every byte it is given, and no two draws are alike", () => {
      const random = make();
      const draws = Array.from({ length: 16 }, () => {
        const draw = new Uint8Array(DRAW);
        random.fill(draw);
        return draw;
      });
      expect(new Set(draws.map((draw) => draw.join(","))).size).toBe(
        draws.length,
      );
      const written = Array.from({ length: DRAW }, (_, at) =>
        draws.some((draw) => draw[at] !== 0),
      );
      expect(written.every(Boolean)).toBe(true);
    });

    test("a draw larger than the system hands out at once is filled whole", () => {
      const draw = new Uint8Array(70_000);
      make().fill(draw);
      expect(draw.subarray(draw.length - 64).some((byte) => byte !== 0)).toBe(
        true,
      );
    });
  });
};

const hex = (bytes: Uint8Array | null): string | null =>
  bytes === null ? null : hexOf(bytes);

const unhex = (text: string): Uint8Array =>
  Uint8Array.from(text.match(/../g) ?? [], (pair) => parseInt(pair, 16));

export const cryptographyContract = (
  adapter: string,
  make: () => Cryptography,
): void => {
  describe(`${adapter} cryptography`, () => {
    test("a secret encapsulated to a key minted to agree opens only under that key, and each encapsulation is another secret", async () => {
      const crypto = make();
      const one = await crypto.mint("agree");
      const other = await crypto.mint("agree");
      expect([
        one.secret.length,
        one.public.length,
        hex(one.public) === hex(other.public),
      ]).toEqual([KEY_SECRET_BYTES, AGREE_PUBLIC_BYTES, false]);
      const sent = await crypto.encapsulate(one.public);
      if (sent === null) throw new Error("a minted key takes no secret");
      expect([sent.cipherText.length, sent.secret.length]).toEqual([
        AGREE_CIPHER_BYTES,
        32,
      ]);
      expect(hex(await crypto.decapsulate(one.secret, sent.cipherText))).toBe(
        hex(sent.secret),
      );
      expect(
        hex(await crypto.decapsulate(other.secret, sent.cipherText)),
      ).not.toBe(hex(sent.secret));
      expect(
        hex((await crypto.encapsulate(one.public))?.secret ?? null),
      ).not.toBe(hex(sent.secret));
    });

    test("a key or a cipher text that is not one takes and gives no secret", async () => {
      const crypto = make();
      const key = await crypto.mint("agree");
      const sent = await crypto.encapsulate(key.public);
      if (sent === null) throw new Error("a minted key takes no secret");
      expect(await crypto.encapsulate(key.public.subarray(1))).toBeNull();
      expect(
        await crypto.encapsulate(new Uint8Array(AGREE_PUBLIC_BYTES)),
      ).toBeNull();
      expect(
        await crypto.decapsulate(key.secret, sent.cipherText.subarray(1)),
      ).toBeNull();
      expect(
        await crypto.decapsulate(key.secret.subarray(1), sent.cipherText),
      ).toBeNull();
      const changed = sent.cipherText.slice();
      changed[0] = (changed[0] ?? 0) ^ 1;
      expect(hex(await crypto.decapsulate(key.secret, changed))).not.toBe(
        hex(sent.secret),
      );
    });

    test("a signature checks only against its own key and its own words", async () => {
      const crypto = make();
      const key = await crypto.mint("sign");
      const other = await crypto.mint("sign");
      const words = bytes("these words");
      const signature = await crypto.sign(key.secret, words);
      expect([key.secret.length, key.public.length, signature.length]).toEqual([
        KEY_SECRET_BYTES,
        SIGN_PUBLIC_BYTES,
        SIGNATURE_BYTES,
      ]);
      expect(await crypto.verify(key.public, words, signature)).toBe(true);
      expect(await crypto.verify(other.public, words, signature)).toBe(false);
      expect(
        await crypto.verify(key.public, bytes("other words"), signature),
      ).toBe(false);
      expect(
        await crypto.verify(key.public, words, signature.subarray(1)),
      ).toBe(false);
      expect(
        await crypto.verify(key.public.subarray(1), words, signature),
      ).toBe(false);
    });

    test("a digest and a derived key are the published answers", async () => {
      const crypto = make();
      expect(hex(await crypto.digest(bytes("abc")))).toBe(
        "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
      );
      const derived = await crypto.derive(
        unhex("0b".repeat(22)),
        unhex("000102030405060708090a0b0c"),
        unhex("f0f1f2f3f4f5f6f7f8f9"),
        42,
      );
      expect(hex(derived)).toBe(
        "3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf34007208d5b887185865",
      );
    });

    test("two shares drawn under one generator meet at one secret, shares under two generators do not, and a share that is not a point meets nothing", async () => {
      const crypto = make();
      const generator = bytes("a code, a session and a fingerprint");
      const phone = await crypto.cpaceShare(generator);
      const daemon = await crypto.cpaceShare(generator);
      const stranger = await crypto.cpaceShare(bytes("another code"));
      expect([
        phone.public.length,
        daemon.public.length,
        hex(phone.public) === hex(daemon.public),
      ]).toEqual([CPACE_SHARE_BYTES, CPACE_SHARE_BYTES, false]);
      const met = await crypto.cpaceMeet(phone.secret, daemon.public);
      expect([met?.length, hex(met)]).toEqual([
        32,
        hex(await crypto.cpaceMeet(daemon.secret, phone.public)),
      ]);
      expect(
        hex(await crypto.cpaceMeet(stranger.secret, daemon.public)),
      ).not.toBe(hex(await crypto.cpaceMeet(daemon.secret, stranger.public)));
      expect([
        await crypto.cpaceMeet(phone.secret, new Uint8Array(CPACE_SHARE_BYTES)),
        await crypto.cpaceMeet(
          phone.secret,
          new Uint8Array(CPACE_SHARE_BYTES).fill(255),
        ),
        await crypto.cpaceMeet(phone.secret, daemon.public.subarray(1)),
      ]).toEqual([null, null, null]);
    });

    test("a nonce is as long as asked, and the next one is another", async () => {
      const crypto = make();
      const one = await crypto.nonce(32);
      const other = await crypto.nonce(32);
      expect([
        one.length,
        (await crypto.nonce(12)).length,
        hex(one) === hex(other),
      ]).toEqual([32, 12, false]);
    });

    test("what is sealed under a key and a nonce opens only under both, and a changed byte does not open", async () => {
      const crypto = make();
      const key = new Uint8Array(32).fill(7);
      const nonce = new Uint8Array(12).fill(1);
      const sealer = await crypto.sealer(key);
      const sealed = await sealer.seal(nonce, bytes("hidden"));
      expect(sealed.length).toBe(6 + 16);
      expect(text((await sealer.open(nonce, sealed)) ?? new Uint8Array())).toBe(
        "hidden",
      );
      expect(await sealer.open(new Uint8Array(12).fill(2), sealed)).toBeNull();
      expect(
        await (
          await crypto.sealer(new Uint8Array(32).fill(8))
        ).open(nonce, sealed),
      ).toBeNull();
      const changed = sealed.slice();
      changed[0] = (changed[0] ?? 0) ^ 1;
      expect(await sealer.open(nonce, changed)).toBeNull();
    });
  });
};

export type EnvSubject = {
  readonly env: Env;
  readonly set: readonly [string, string];
  readonly unset: string;
};

export const envContract = (adapter: string, make: () => EnvSubject): void => {
  describe(`${adapter} environment`, () => {
    test("a variable reads back as it is set, alone and in the whole environment", () => {
      const {
        env,
        set: [name, value],
      } = make();
      expect(env.var(name)).toBe(value);
      expect(env.vars()[name]).toBe(value);
    });

    test("a variable that is not set reads back as not set, alone and in the whole environment", () => {
      const { env, unset } = make();
      expect(env.var(unset)).toBeNull();
      expect(Object.hasOwn(env.vars(), unset)).toBe(false);
    });
  });
};

export type Programs = {
  readonly echo: string;
  readonly env: string;
  readonly sleep: string;
  readonly cat: string;
  readonly sh: string;
  readonly missing: string;
};

export const NOISY =
  's=e; for _ in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17; do s="$s$s"; done; printf \'%slast words\' "$s" >&2; echo done';

export type ProcessesSubject = {
  readonly processes: Processes;
  readonly cwd: string;
  readonly programs: Programs;
};

const started = async (
  starting: ReturnType<Processes["group"]>,
): Promise<Group> => {
  const result = await starting;
  if (result.kind !== "started")
    throw new Error(`the program did not start: ${JSON.stringify(result)}`);
  return result.group;
};

const startedPiped = async (
  starting: ReturnType<Processes["pipe"]>,
): Promise<Piped> => {
  const result = await starting;
  if (result.kind !== "started")
    throw new Error(
      `the program did not start with pipes: ${JSON.stringify(result)}`,
    );
  return result.piped;
};

const fromAnotherBoot = (id: GroupId): GroupId => {
  const forged = parseGroupId(`${id.pgid}@${id.boot - A_DAY_S}`);
  if ("kind" in forged)
    throw new Error("a group id from another boot did not read");
  return forged;
};

export const processesContract = (
  adapter: string,
  make: () => Promise<ProcessesSubject>,
): void => {
  describe(`${adapter} processes`, () => {
    test("a run ends with its program's code and what it printed", async () => {
      const { processes, cwd, programs } = await make();
      const echoed = await processes.run(
        command(programs.echo, ["hello"], cwd),
        null,
      );
      expect(succeeded(echoed)).toBe(true);
      expect(text(echoed.stdout)).toBe("hello\n");
    });

    test("a child sees exactly the environment it was given", async () => {
      const { processes, cwd, programs } = await make();
      const shown = await processes.run(
        { ...command(programs.env, [], cwd), env: [["TEND_ONLY", "this"]] },
        null,
      );
      expect(text(shown.stdout)).toBe("TEND_ONLY=this\n");
    });

    test("a missing program never starts: a run ends not started, a group and a pipe are refused as not found", async () => {
      const { processes, cwd, programs } = await make();
      expect(
        (await processes.run(command(programs.missing, [], cwd), null)).exit
          .kind,
      ).toBe("not-started");
      expect(
        (await processes.group(command(programs.missing, [], cwd))).kind,
      ).toBe("not-found");
      expect(
        (await processes.pipe(command(programs.missing, [], cwd))).kind,
      ).toBe("not-found");
    });

    test("a run whose signal aborts rejects with the reason", async () => {
      const { processes, cwd, programs } = await make();
      const stop = new AbortController();
      const running = processes.run(
        command(programs.sleep, ["30"], cwd),
        stop.signal,
      );
      stop.abort("no longer wanted");
      await expect(running).rejects.toBe("no longer wanted");
    });

    test("a killed group ends by the kill signal", async () => {
      const { processes, cwd, programs } = await make();
      const group = await started(
        processes.group(command(programs.sleep, ["30"], cwd)),
      );
      expect(await group.kill()).toEqual({ kind: "signal", signal: KILLED });
    });

    test("a group's id reads back from the text it is stored as", async () => {
      const { processes, cwd, programs } = await make();
      const group = await started(
        processes.group(command(programs.sleep, ["30"], cwd)),
      );
      expect(parseGroupId(groupIdText(group.id))).toEqual(group.id);
      await group.kill();
    });

    test("a group known only by its id is killed by it; an id from another boot kills nothing and answers false", async () => {
      const { processes, cwd, programs } = await make();
      const group = await started(
        processes.group(command(programs.sleep, ["30"], cwd)),
      );
      expect(processes.kill(fromAnotherBoot(group.id))).toBe(false);
      expect(processes.kill(group.id)).toBe(true);
      expect(await group.wait()).toEqual({ kind: "signal", signal: KILLED });
      expect(processes.kill(group.id)).toBe(false);
    });

    test("a piped program reads what it is sent and prints to the reader; closing its input ends it", async () => {
      const { processes, cwd, programs } = await make();
      const cat = await startedPiped(
        processes.pipe(command(programs.cat, [], cwd)),
      );
      await cat.input.write(bytes("hello\n"));
      await cat.input.close();
      expect(text(await new Response(cat.output).bytes())).toBe("hello\n");
      expect(await cat.group.wait()).toEqual({ kind: "code", code: 0 });
    });

    test("closing the input of a piped program that has already ended answers at once", async () => {
      const { processes, cwd, programs } = await make();
      const gone = await startedPiped(
        processes.pipe(command(programs.cat, [], cwd)),
      );
      await gone.group.kill();
      expect(await gone.group.wait()).toEqual({
        kind: "signal",
        signal: KILLED,
      });
      await gone.input.write(bytes("late\n")).catch(() => null);
      await gone.input.close();
      await gone.input.close();
    });

    test("a piped program that is killed ends what it prints", async () => {
      const { processes, cwd, programs } = await make();
      const cat = await startedPiped(
        processes.pipe(command(programs.cat, [], cwd)),
      );
      await cat.group.kill();
      expect(text(await new Response(cat.output).bytes())).toBe("");
    });

    test("a piped program that says a lot on its error stream never stalls on it, and the last 16 KiB of what it said are kept", async () => {
      const { processes, cwd, programs } = await make();
      const noisy = await startedPiped(
        processes.pipe(command(programs.sh, ["-c", NOISY], cwd)),
      );
      await noisy.input.close();
      expect(text(await new Response(noisy.output).bytes())).toBe("done\n");
      expect(await noisy.group.wait()).toEqual({ kind: "code", code: 0 });
      const said = text(noisy.errors());
      expect([
        said.length,
        said.startsWith("e"),
        said.endsWith("eelast words"),
      ]).toEqual([ERRORS_KEPT, true, true]);
    });

    test("a terminal hands on what its command printed, then ends once", async () => {
      const { processes, cwd, programs } = await make();
      let printed = "";
      let ends = 0;
      const ended = Promise.withResolvers<void>();
      const started = await processes.terminal(
        command(programs.echo, ["hello"], cwd),
        { rows: 24, cols: 80 },
        {
          data: (bytes) => {
            printed += text(bytes);
          },
          end: () => {
            ends += 1;
            ended.resolve();
          },
        },
      );
      if (started.kind !== "started")
        throw new Error(
          `the terminal did not start: ${JSON.stringify(started)}`,
        );
      await ended.promise;
      await started.terminal.stop();
      expect([printed, ends]).toEqual(["hello\r\n", 1]);
    });

    test("a stopped terminal takes no more input and no more resizing, and stopping it again is answered", async () => {
      const { processes, cwd, programs } = await make();
      const started = await processes.terminal(
        command(programs.cat, [], cwd),
        { rows: 24, cols: 80 },
        { data: () => {}, end: () => {} },
      );
      if (started.kind !== "started")
        throw new Error(
          `the terminal did not start: ${JSON.stringify(started)}`,
        );
      const terminal: Terminal = started.terminal;
      expect([
        terminal.write(bytes("a")),
        terminal.resize({ rows: 30, cols: 100 }),
      ]).toEqual([true, true]);
      await terminal.stop();
      await terminal.stop();
      expect([
        terminal.write(bytes("b")),
        terminal.resize({ rows: 31, cols: 101 }),
      ]).toEqual([false, false]);
    });
  });
};

export type FilesSubject = {
  readonly files: Files;
  readonly root: string;
};

const refusedAs = async (
  work: Promise<unknown>,
): Promise<FileErrorKind | "answered"> => {
  try {
    await work;
    return "answered";
  } catch (error) {
    if (error instanceof FileError) return error.kind;
    throw error;
  }
};

const linkedTo = async (files: Files, path: string): Promise<string> => {
  const found = await files.kind(path);
  if (found.kind !== "symlink")
    throw new Error(`${path} did not read as a symlink: ${found.kind}`);
  return found.to;
};

const heldBy = async (files: Files, path: string): Promise<string> => {
  const taken = await files.lock(path, "a second holder");
  if (taken.kind !== "held")
    throw new Error(`a held file was not refused as held: ${path}`);
  return taken.by;
};

const locked = async (
  files: Files,
  path: string,
  holder: string,
): Promise<Lock> => {
  const taken = await files.lock(path, holder);
  if (taken.kind !== "locked")
    throw new Error(`${path} was refused, held by ${taken.by}`);
  return taken.lock;
};

export const filesContract = (
  adapter: string,
  make: () => Promise<FilesSubject>,
): void => {
  describe(`${adapter} files`, () => {
    test("a write makes the missing folders, a second write replaces the first, and a folder lists its entries sorted", async () => {
      const { files, root } = await make();
      await files.writeAtomic(`${root}/a/b/note.txt`, bytes("one"));
      await files.writeAtomic(`${root}/a/b/note.txt`, bytes("two"));
      expect(text(await files.read(`${root}/a/b/note.txt`))).toBe("two");
      await files.writeAtomic(`${root}/a/c.txt`, bytes("c"));
      expect(await files.list(`${root}/a`)).toEqual([
        `${root}/a/b`,
        `${root}/a/c.txt`,
      ]);
    });

    test("list can be passed directly to map across folders", async () => {
      const { files, root } = await make();
      await files.writeAtomic(`${root}/one/a`, bytes("a"));
      await files.writeAtomic(`${root}/two/b`, bytes("b"));
      const folders = [`${root}/one`, `${root}/two`];
      expect(await Promise.all(folders.map(files.list))).toEqual([
        [`${root}/one/a`],
        [`${root}/two/b`],
      ]);
    });

    test("a filtered list still controls which entries a preview sees", async () => {
      const { files, root } = await make();
      await files.writeAtomic(`${root}/show`, bytes("one"));
      await files.writeAtomic(`${root}/hide`, bytes("two"));
      const filtered: Files = {
        ...files,
        list: async (path) =>
          (await files.list(path)).filter((entry) => entry.endsWith("/show")),
      };
      const regular = new Set<string>();
      expect(await listWithHints(filtered, root, regular)).toEqual([
        `${root}/show`,
      ]);
      expect(regular.size).toBe(0);
    });

    test("listing can report regular files without following links or dropping other entries", async () => {
      const { files, root } = await make();
      const folder = `${root}/folder`;
      await files.writeAtomic(`${folder}/note`, bytes("one"));
      await files.writeProgram(`${folder}/run`, bytes("two"));
      await files.createDirAll(`${folder}/child`);
      await files.symlink("note", `${folder}/link`);
      const regular = new Set<string>();
      expect(await listWithHints(files, folder, regular)).toEqual([
        `${folder}/child`,
        `${folder}/link`,
        `${folder}/note`,
        `${folder}/run`,
      ]);
      expect([...regular].sort()).toEqual([`${folder}/note`, `${folder}/run`]);
      expect(
        await refusedAs(listWithHints(files, `${root}/missing`, new Set())),
      ).toBe("missing");
    });

    test("a folder renamed takes its contents with it, and renaming what is not there is refused as missing", async () => {
      const { files, root } = await make();
      await files.writeAtomic(`${root}/a/b/note.txt`, bytes("two"));
      await files.rename(`${root}/a/b`, `${root}/a/moved`);
      expect(text(await files.read(`${root}/a/moved/note.txt`))).toBe("two");
      expect(await refusedAs(files.read(`${root}/a/b/note.txt`))).toBe(
        "missing",
      );
      expect(
        await refusedAs(files.rename(`${root}/nothing`, `${root}/x`)),
      ).toBe("missing");
    });

    test("a remove takes a file, or a folder and all inside it, and removing what is gone is no error", async () => {
      const { files, root } = await make();
      await files.writeAtomic(`${root}/a/b/note.txt`, bytes("two"));
      await files.writeAtomic(`${root}/a/c.txt`, bytes("c"));
      await files.remove(`${root}/a/c.txt`);
      await files.remove(`${root}/a`);
      await files.remove(`${root}/a`);
      expect(await refusedAs(files.list(`${root}/a`))).toBe("missing");
    });

    test("a private write replaces the file and leaves no draft behind", async () => {
      const { files, root } = await make();
      await files.writePrivate(`${root}/own/secret`, bytes("one"));
      await files.writePrivate(`${root}/own/secret`, bytes("two"));
      expect(text(await files.read(`${root}/own/secret`))).toBe("two");
      expect(await files.list(`${root}/own`)).toEqual([`${root}/own/secret`]);
    });

    test("an append adds to the end of a file, making the file and its folders when they are not there, and leaves no draft behind", async () => {
      const { files, root } = await make();
      const rows = `${root}/kept/deep/rows.ndjson`;
      await files.appendPrivate(rows, bytes("one\n"));
      await files.appendPrivate(rows, bytes("two\n"));
      await files.appendPrivate(rows, new Uint8Array());
      expect(text(await files.read(rows))).toBe("one\ntwo\n");
      expect(await files.list(`${root}/kept/deep`)).toEqual([rows]);
      expect(
        await refusedAs(files.appendPrivate(`${root}/kept`, bytes("x"))),
      ).toBe("other");
    });

    test("a program written is one the system may run, moves with its folder, and a plain write over it ends that", async () => {
      const { files, root } = await make();
      await files.writeProgram(`${root}/bin/run`, bytes("#!/bin/sh\n"));
      await files.writeAtomic(`${root}/plain`, bytes("plain"));
      expect(text(await files.read(`${root}/bin/run`))).toBe("#!/bin/sh\n");
      expect(await files.isProgram(`${root}/bin/run`)).toBe(true);
      expect(await files.isProgram(`${root}/plain`)).toBe(false);
      await files.rename(`${root}/bin`, `${root}/moved`);
      expect(await files.isProgram(`${root}/moved/run`)).toBe(true);
      await files.writeAtomic(`${root}/moved/run`, bytes("plain"));
      expect(await files.isProgram(`${root}/moved/run`)).toBe(false);
      expect(await refusedAs(files.isProgram(`${root}/bin/run`))).toBe(
        "missing",
      );
    });

    test("a folder is made with those above it, a folder already there is no error, and neither replaces a file or is replaced by one", async () => {
      const { files, root } = await make();
      await files.createDirAll(`${root}/made/empty`);
      await files.createDirAll(`${root}/made/empty`);
      expect(await files.list(`${root}/made/empty`)).toEqual([]);
      await files.writeAtomic(`${root}/file`, bytes("file"));
      expect(await refusedAs(files.createDirAll(`${root}/file`))).not.toBe(
        "answered",
      );
      expect(
        await refusedAs(files.writeAtomic(`${root}/made/empty`, bytes("over"))),
      ).not.toBe("answered");
    });

    test("a lock names its holder, refuses a second holder by that name, and lets the next take it once released", async () => {
      const { files, root } = await make();
      const first = await locked(
        files,
        `${root}/held/writer.lock`,
        "the first",
      );
      expect(await heldBy(files, `${root}/held/writer.lock`)).toBe("the first");
      expect(text(await files.read(`${root}/held/writer.lock`))).toBe(
        "the first",
      );
      const other = await locked(files, `${root}/held/other.lock`, "two");
      await first.release();
      const second = await locked(files, `${root}/held/writer.lock`, "two");
      expect(await heldBy(files, `${root}/held/writer.lock`)).toBe("two");
      await Promise.all([other.release(), second.release()]);
    });

    test("a symlink reads as one, is never made over anything, and a path through it reaches where it points", async () => {
      const { files, root } = await make();
      await files.writeAtomic(`${root}/kept/note.txt`, bytes("kept"));
      await files.symlink("kept", `${root}/link`);
      expect(await files.isSymlink(`${root}/link`)).toBe(true);
      expect(await refusedAs(files.symlink("kept", `${root}/link`))).toBe(
        "exists",
      );
      expect(
        await refusedAs(files.symlink("kept", `${root}/kept/note.txt`)),
      ).toBe("exists");
      await files.writeAtomic(`${root}/link/through.txt`, bytes("through"));
      expect(text(await files.read(`${root}/kept/through.txt`))).toBe(
        "through",
      );
      expect(await files.list(`${root}/link`)).toEqual([
        `${root}/link/note.txt`,
        `${root}/link/through.txt`,
      ]);
    });

    test("a path answers what it is itself, and only a symlink reads as one", async () => {
      const { files, root } = await make();
      await files.writeAtomic(`${root}/kept/note.txt`, bytes("kept"));
      await files.symlink("kept", `${root}/link`);
      await files.writeAtomic(`${root}/link/through.txt`, bytes("through"));
      const plain = [
        `${root}/kept`,
        `${root}/link/through.txt`,
        `${root}/nothing`,
        `${root}/kept/note.txt/below`,
      ];
      expect(
        await Promise.all(plain.map((path) => files.isSymlink(path))),
      ).toEqual([false, false, false, false]);
      expect(
        (await Promise.all(plain.map((path) => files.kind(path)))).map(
          (found) => found.kind,
        ),
      ).toEqual(["folder", "file", "missing", "missing"]);
    });

    test("a file's stamp holds while nothing writes it, moves on every write, even of the same bytes, reads through a symlink, and a missing path or a folder has none", async () => {
      const { files, root } = await make();
      const note = `${root}/stamped/note.txt`;
      await files.writeAtomic(note, bytes("first"));
      await files.symlink("note.txt", `${root}/stamped/link`);
      const first = await files.stamp(note);
      expect([
        first === null,
        await files.stamp(note),
        await files.stamp(`${root}/stamped/link`),
      ]).toEqual([false, first, first]);
      await files.writeAtomic(note, bytes("second, and longer"));
      const second = await files.stamp(note);
      expect([
        second === null,
        second === first,
        await files.stamp(`${root}/stamped/link`),
      ]).toEqual([false, false, second]);
      await files.writeAtomic(note, bytes("second, and longer"));
      expect((await files.stamp(note)) === second).toBe(false);
      expect([
        await files.stamp(`${root}/stamped/nothing`),
        await files.stamp(`${root}/stamped`),
      ]).toEqual([null, null]);
    });

    test("a file's size is its bytes, a missing path or a folder has none, and the disk under a folder has free space to tell", async () => {
      const { files, root } = await make();
      await files.appendPrivate(`${root}/sized/one`, bytes("abc"));
      await files.appendPrivate(`${root}/sized/one`, bytes("de"));
      expect([
        await files.size(`${root}/sized/one`),
        await files.size(`${root}/sized/none`),
        await files.size(`${root}/sized`),
      ]).toEqual([5, null, null]);
      expect(await files.free(`${root}/sized`)).toBeGreaterThan(0);
      expect(await files.capacity(`${root}/sized`)).toBeGreaterThanOrEqual(
        await files.free(`${root}/sized`),
      );
    });

    test("a ranged read answers the bytes from its offset, fewer at the end, none past it, and a missing file is refused as missing", async () => {
      const { files, root } = await make();
      await files.writePrivate(`${root}/ranged/one`, bytes("abcdef"));
      expect(text(await files.readRange(`${root}/ranged/one`, 1, 3))).toBe(
        "bcd",
      );
      expect(text(await files.readRange(`${root}/ranged/one`, 4, 10))).toBe(
        "ef",
      );
      expect((await files.readRange(`${root}/ranged/one`, 6, 4)).length).toBe(
        0,
      );
      expect(
        await refusedAs(files.readRange(`${root}/ranged/none`, 0, 1)),
      ).toBe("missing");
    });

    test("a bounded copy makes the folders and a private file of the same bytes; one over the bound leaves nothing; a missing source is refused as missing", async () => {
      const { files, root } = await make();
      await files.writeAtomic(`${root}/copy/from`, bytes("twelve bytes"));
      expect(
        await files.copyPrivate(
          `${root}/copy/from`,
          `${root}/copy/deep/to`,
          12,
        ),
      ).toEqual({ kind: "copied", bytes: 12 });
      expect(text(await files.read(`${root}/copy/deep/to`))).toBe(
        "twelve bytes",
      );
      await files.writeAtomic(`${root}/copy/from`, bytes("changed"));
      expect(text(await files.read(`${root}/copy/deep/to`))).toBe(
        "twelve bytes",
      );
      await files.writeAtomic(`${root}/copy/from`, bytes("thirteen byte"));
      expect(
        await files.copyPrivate(`${root}/copy/from`, `${root}/copy/over`, 12),
      ).toEqual({ kind: "over", most: 12 });
      expect(await files.list(`${root}/copy`)).toEqual([
        `${root}/copy/deep`,
        `${root}/copy/from`,
      ]);
      expect(
        await refusedAs(
          files.copyPrivate(`${root}/copy/none`, `${root}/copy/x`, 12),
        ),
      ).toBe("missing");
    });

    test("a file placed under a free name takes it and leaves its old name; a taken name refuses and both files stay as they were", async () => {
      const { files, root } = await make();
      await files.writeAtomic(`${root}/place/.part`, bytes("new"));
      await files.writeAtomic(`${root}/place/taken`, bytes("old"));
      expect(
        await files.placeNew(`${root}/place/.part`, `${root}/place/taken`),
      ).toEqual({ kind: "taken" });
      expect([
        text(await files.read(`${root}/place/.part`)),
        text(await files.read(`${root}/place/taken`)),
      ]).toEqual(["new", "old"]);
      expect(
        await files.placeNew(`${root}/place/.part`, `${root}/place/free`),
      ).toEqual({ kind: "placed" });
      expect(await files.list(`${root}/place`)).toEqual([
        `${root}/place/free`,
        `${root}/place/taken`,
      ]);
      expect(text(await files.read(`${root}/place/free`))).toBe("new");
    });

    test("removing a symlink removes it and never what it points to", async () => {
      const { files, root } = await make();
      await files.writeAtomic(`${root}/kept/note.txt`, bytes("kept"));
      await files.symlink("kept", `${root}/link`);
      await files.remove(`${root}/link`);
      expect(await files.isSymlink(`${root}/link`)).toBe(false);
      expect(await files.list(`${root}/kept`)).toEqual([
        `${root}/kept/note.txt`,
      ]);
    });

    test("a symlink in a loop answers the path it holds, and a probe through the loop is an error", async () => {
      const { files, root } = await make();
      await files.symlink("loop", `${root}/loops/loop`);
      expect(await linkedTo(files, `${root}/loops/loop`)).toBe("loop");
      expect(
        await refusedAs(files.isSymlink(`${root}/loops/loop/below`)),
      ).not.toBe("answered");
      expect(
        await refusedAs(files.canonicalize(`${root}/loops/loop`)),
      ).not.toBe("answered");
    });

    test("a regular file is read whole through one handle, up to the most asked for", async () => {
      const { files, root: made } = await make();
      const root = await files.canonicalize(made);
      await files.writeAtomic(`${root}/page.html`, bytes("<p>Juniper</p>"));
      const read = await files.readRegular(`${root}/page.html`, 1024);
      expect(read.kind).toBe("read");
      if (read.kind === "read")
        expect(new TextDecoder().decode(read.bytes)).toBe("<p>Juniper</p>");
      expect(await files.readRegular(`${root}/page.html`, 5)).toEqual({
        kind: "over",
        size: 14,
      });
    });

    test("a link, a folder or nothing at the path is refused by name, never followed", async () => {
      const { files, root: made } = await make();
      const root = await files.canonicalize(made);
      await files.writeAtomic(`${root}/kept/page.html`, bytes("<p>kept</p>"));
      await files.symlink("kept/page.html", `${root}/linked.html`);
      expect([
        await files.readRegular(`${root}/linked.html`, 1024),
        await files.readRegular(`${root}/kept`, 1024),
        await files.readRegular(`${root}/gone.html`, 1024),
      ]).toEqual([{ kind: "link" }, { kind: "special" }, { kind: "missing" }]);
    });

    test("a folder along the path that is a link is refused, never followed, even when what it points to is a plain file", async () => {
      const { files, root: made } = await make();
      const root = await files.canonicalize(made);
      await files.writeAtomic(
        `${root}/elsewhere/page.html`,
        bytes("<p>not here</p>"),
      );
      await files.createDirAll(`${root}/inside`);
      await files.symlink(`${root}/elsewhere`, `${root}/inside/designs`);
      expect(
        await files.readRegular(`${root}/inside/designs/page.html`, 1024),
      ).toEqual({ kind: "link" });
    });

    test("a path resolves as the system's does: each symlink followed, a `..` taken from where it points", async () => {
      const { files, root } = await make();
      const resolved = await files.canonicalize(root);
      await files.writeAtomic(`${root}/deep/in/note.txt`, bytes("deep"));
      await files.symlink("./deep/in", `${root}/up`);
      expect(await linkedTo(files, `${root}/up`)).toBe("./deep/in");
      expect(await files.canonicalize(`${root}/up/note.txt`)).toBe(
        `${resolved}/deep/in/note.txt`,
      );
      expect(await files.canonicalize(`${root}/up/..`)).toBe(
        `${resolved}/deep`,
      );
      const missing = [
        `${root}/nothing`,
        `${root}/nothing/..`,
        `${root}/up/nothing`,
      ];
      expect(
        await Promise.all(
          missing.map((path) => refusedAs(files.canonicalize(path))),
        ),
      ).toEqual(["missing", "missing", "missing"]);
    });
  });
};

export type HttpSubject = {
  readonly http: Http;
  readonly base: string;
  readonly unreachable: string;
};

export const get = (url: string) => ({
  method: "GET" as const,
  url,
  redirects: "follow" as const,
  socket: null,
  headers: [],
  body: new Uint8Array(),
});

export const httpContract = (
  adapter: string,
  make: () => HttpSubject,
): void => {
  describe(`${adapter} http`, () => {
    test("a request is answered with its status and body", async () => {
      const { http, base } = make();
      const pong = await http.send(get(`${base}/ping`), null);
      if (pong.kind !== "response")
        throw new Error(`ping was not answered: ${pong.kind}`);
      expect([pong.status, text(pong.body)]).toEqual([200, "pong"]);
    });

    test("a request's body reaches the server", async () => {
      const { http, base } = make();
      const echo = await http.send(
        {
          method: "POST",
          url: `${base}/echo`,
          redirects: "follow",
          socket: null,
          headers: [["x-tend", "1"]],
          body: bytes("hi"),
        },
        null,
      );
      if (echo.kind !== "response")
        throw new Error(`echo was not answered: ${echo.kind}`);
      expect(text(echo.body)).toBe("hi");
    });

    test("a redirect is followed only when asked, and otherwise is the answer", async () => {
      const { http, base } = make();
      const moved = (redirects: "follow" | "answer") =>
        http.send({ ...get(`${base}/moved`), redirects }, null);
      const [answered, followed] = [
        await moved("answer"),
        await moved("follow"),
      ];
      const seen = (answer: HttpAnswer) =>
        answer.kind === "response"
          ? [
              answer.status,
              answer.headers.find(
                ([name]) => name.toLowerCase() === "location",
              )?.[1] ?? null,
              text(answer.body),
            ]
          : [answer.kind];
      expect([seen(answered), seen(followed)]).toEqual([
        [302, "/ping", ""],
        [200, null, "pong"],
      ]);
    });

    test("a streamed answer carries its status and its body as it arrives", async () => {
      const { http, base } = make();
      const pong = await http.stream(get(`${base}/ping`), null);
      if (pong.kind !== "response")
        throw new Error(`ping was not answered: ${pong.kind}`);
      expect([pong.status, await new Response(pong.body).text()]).toEqual([
        200,
        "pong",
      ]);
    });

    test("a host nothing listens on is unreachable", async () => {
      const { http, unreachable } = make();
      expect((await http.send(get(`${unreachable}/ping`), null)).kind).toBe(
        "unreachable",
      );
      expect((await http.stream(get(`${unreachable}/ping`), null)).kind).toBe(
        "unreachable",
      );
    });

    test("a request never answered ends only by its caller's signal, with its reason", async () => {
      const { http, base } = make();
      const deadline = new AbortController();
      const stalled = http.send(get(`${base}/stall`), deadline.signal);
      expect(await settled(stalled)).toBe(false);
      deadline.abort("past its deadline");
      await expect(stalled).rejects.toBe("past its deadline");
    });

    test("a streamed body stopped partway by its caller's signal ends with that reason", async () => {
      const { http, base } = make();
      const deadline = new AbortController();
      const answer = await http.stream(get(`${base}/trickle`), deadline.signal);
      if (answer.kind !== "response")
        throw new Error(`trickle was not answered: ${answer.kind}`);
      const reader = answer.body.getReader();
      const first = await reader.read();
      expect(text(first.value ?? new Uint8Array())).toBe("part");
      deadline.abort("past its deadline");
      await expect(reader.read()).rejects.toBe("past its deadline");
    });
  });
};

export type SocketsSubject = {
  readonly sockets: Sockets;
  readonly http: Http;
  readonly folder: string;
};

const onSocket = (
  socket: string,
  method: "GET" | "POST",
  path: string,
  body: string,
) => ({
  method,
  url: `http://tend${path}`,
  redirects: "follow" as const,
  socket,
  headers: [["x-tend", "1"]] as const,
  body: bytes(body),
});

export const socketsContract = (
  adapter: string,
  make: () => Promise<SocketsSubject>,
): void => {
  describe(`${adapter} sockets`, () => {
    test("a send to a listening socket round-trips: the server sees the request, the sender its answer", async () => {
      const { sockets, http, folder } = await make();
      const socket = `${folder}/round.sock`;
      const seen: string[] = [];
      const listening = await sockets.listen(socket, async (arrived) => {
        seen.push(
          `${arrived.method} ${arrived.path} ${arrived.headers.find(([name]) => name === "x-tend")?.[1]} ${text(arrived.body)}`,
        );
        return {
          kind: "whole",
          status: 201,
          headers: [["x-said", "back"]],
          body: bytes(`got ${text(arrived.body)}`),
        };
      });
      if (listening.kind !== "listening")
        throw new Error(`the socket was not listened on: ${listening.why}`);
      const answer = await http.send(
        onSocket(socket, "POST", "/v1/echo", "hi"),
        null,
      );
      await listening.listener.close();
      if (answer.kind !== "response")
        throw new Error(`the send was not answered: ${answer.kind}`);
      expect([
        answer.status,
        answer.headers.find(([name]) => name === "x-said")?.[1],
        text(answer.body),
        seen,
      ]).toEqual([201, "back", "got hi", ["POST /v1/echo 1 hi"]]);
    });

    test("a request's query reaches the server as part of its path", async () => {
      const { sockets, http, folder } = await make();
      const socket = `${folder}/query.sock`;
      const seen: string[] = [];
      const listening = await sockets.listen(socket, async (arrived) => {
        seen.push(arrived.path);
        return { kind: "whole", status: 200, headers: [], body: bytes("") };
      });
      if (listening.kind !== "listening")
        throw new Error(`the socket was not listened on: ${listening.why}`);
      await http.send(
        onSocket(socket, "GET", "/v1/update/hold?wait=0", ""),
        null,
      );
      await http.send(onSocket(socket, "GET", "/v1/health", ""), null);
      await listening.listener.close();
      expect(seen).toEqual(["/v1/update/hold?wait=0", "/v1/health"]);
    });

    test("an answer served as lines reaches the sender whole once its lines end", async () => {
      const { sockets, http, folder } = await make();
      const socket = `${folder}/lines.sock`;
      const lines = async function* () {
        yield bytes("one\n");
        yield bytes("two\n");
      };
      const listening = await sockets.listen(socket, async () => ({
        kind: "lines",
        status: 200,
        headers: [],
        lines: lines(),
      }));
      if (listening.kind !== "listening")
        throw new Error(`the socket was not listened on: ${listening.why}`);
      const answer = await http.send(
        onSocket(socket, "GET", "/v1/lines", ""),
        null,
      );
      await listening.listener.close();
      if (answer.kind !== "response")
        throw new Error(`the send was not answered: ${answer.kind}`);
      expect(text(answer.body)).toBe("one\ntwo\n");
    });

    test("a socket already listened on refuses a second listener", async () => {
      const { sockets, folder } = await make();
      const socket = `${folder}/twice.sock`;
      const first = await sockets.listen(socket, async () => ({
        kind: "whole",
        status: 200,
        headers: [],
        body: new Uint8Array(),
      }));
      const second = await sockets.listen(socket, async () => ({
        kind: "whole",
        status: 200,
        headers: [],
        body: new Uint8Array(),
      }));
      if (first.kind === "listening") await first.listener.close();
      expect([first.kind, second.kind]).toEqual(["listening", "refused"]);
    });

    test("a closed listener answers nothing more: a send to its socket is unreachable", async () => {
      const { sockets, http, folder } = await make();
      const socket = `${folder}/closed.sock`;
      const listening = await sockets.listen(socket, async () => ({
        kind: "whole",
        status: 200,
        headers: [],
        body: bytes("here"),
      }));
      if (listening.kind !== "listening")
        throw new Error(`the socket was not listened on: ${listening.why}`);
      await listening.listener.close();
      expect(
        (await http.send(onSocket(socket, "GET", "/v1/health", ""), null)).kind,
      ).toBe("unreachable");
    });

    test("a wire dialed to an accepted socket carries bytes whole and in order each way; one end letting go ends what the other hears after all it sent, and it still hears the other until that end lets go too", async () => {
      const { sockets, folder } = await make();
      const { accepting, wires } = await accepted(
        sockets,
        `${folder}/wire.sock`,
      );
      const near = await dialed(sockets, `${folder}/wire.sock`);
      const far = await nextWire(wires);
      const farHeard = heardAll(far);
      for (const chunk of ["one ", "two ", "three"])
        expect(await near.write(bytes(chunk))).toBe(true);
      await near.end();
      expect(await farHeard).toBe("one two three");
      expect(await far.write(bytes("answer"))).toBe(true);
      await far.end();
      expect(await heardAll(near)).toBe("answer");
      await accepting.close();
    });

    test("a connection that says nothing never holds up the next one", async () => {
      const { sockets, folder } = await make();
      const { accepting, wires } = await accepted(
        sockets,
        `${folder}/quiet.sock`,
      );
      const silent = await dialed(sockets, `${folder}/quiet.sock`);
      const first = await nextWire(wires);
      const talking = await dialed(sockets, `${folder}/quiet.sock`);
      const second = await nextWire(wires);
      await talking.write(bytes("first in"));
      await talking.end();
      expect(await heardAll(second)).toBe("first in");
      await Promise.all([silent.end(), first.end()]);
      await accepting.close();
    });

    test("a write answers false once its wire is gone: after this end let go, and after the other end dropped it", async () => {
      const { sockets, folder } = await make();
      const { accepting, wires } = await accepted(
        sockets,
        `${folder}/gone.sock`,
      );
      const near = await dialed(sockets, `${folder}/gone.sock`);
      const far = await nextWire(wires);
      await far.end();
      expect(await far.write(bytes("late"))).toBe(false);
      await far.incoming.cancel();
      expect(await heardAll(near)).toBe("");
      let written = await near.write(bytes("to nobody"));
      for (let tries = 0; written && tries < 50; tries += 1)
        written = await near.write(bytes("to nobody"));
      expect(written).toBe(false);
      await accepting.close();
    });

    test("a socket nothing accepts on is unreachable, an accepted socket refuses a second acceptor, and once closed it is unreachable again", async () => {
      const { sockets, folder } = await make();
      const socket = `${folder}/once.sock`;
      expect((await sockets.dial(socket)).kind).toBe("unreachable");
      const { accepting } = await accepted(sockets, socket);
      expect((await sockets.accept(socket)).kind).toBe("refused");
      await accepting.close();
      expect((await sockets.dial(socket)).kind).toBe("unreachable");
      const again = await sockets.accept(socket);
      expect(again.kind).toBe("accepting");
      if (again.kind === "accepting") await again.close();
    });
  });
};

const accepted = async (
  sockets: Sockets,
  socket: string,
): Promise<{
  readonly accepting: { close(): Promise<void> };
  readonly wires: ReadableStreamDefaultReader<Wire>;
}> => {
  const accepting = await sockets.accept(socket);
  if (accepting.kind !== "accepting")
    throw new Error(`the socket was not accepted on: ${accepting.why}`);
  return { accepting, wires: accepting.wires.getReader() };
};

const dialed = async (sockets: Sockets, socket: string): Promise<Wire> => {
  const dialing = await sockets.dial(socket);
  if (dialing.kind !== "dialed")
    throw new Error(`the socket was not reached: ${dialing.why}`);
  return dialing.wire;
};

const nextWire = async (
  wires: ReadableStreamDefaultReader<Wire>,
): Promise<Wire> => {
  const next = await wires.read();
  if (next.done) throw new Error("the socket stopped accepting");
  return next.value;
};

const heardAll = async (wire: Wire): Promise<string> =>
  text(await new Response(wire.incoming).bytes());

export type LinesSubject = {
  readonly lines: Lines & StoppableLines;
  readonly echo: string;
  readonly nothing: string;
};

export const LINE_ECHO_CLOSE = "close";
export const LINE_ECHO_CODE = 4410;
export const LINE_ECHO_REASON = "replaced by a newer claim";

type HeardLine = LineHeard & {
  readonly heard: string[];
  readonly ended: Promise<{ readonly code: number; readonly reason: string }>;
  heardAll(count: number): Promise<readonly string[]>;
};

const hearing = (): HeardLine => {
  const heard: string[] = [];
  const waiting: Array<() => void> = [];
  const ended = Promise.withResolvers<{
    readonly code: number;
    readonly reason: string;
  }>();
  const tell = (said: string): void => {
    heard.push(said);
    waiting.splice(0).forEach((wake) => wake());
  };
  const heardAll = async (count: number): Promise<readonly string[]> => {
    while (heard.length < count)
      await new Promise<void>((resolve) => waiting.push(resolve));
    return [...heard];
  };
  return {
    heard,
    ended: ended.promise,
    heardAll,
    text: (message) => tell(`text ${message}`),
    bytes: (message) => tell(`bytes ${[...message].join(",")}`),
    closed: (code, reason) => ended.resolve({ code, reason }),
  };
};

export const linesContract = (
  adapter: string,
  make: () => Promise<LinesSubject>,
): void => {
  describe(`${adapter} lines`, () => {
    test("a line dialled carries text and bytes each way, whole and in order", async () => {
      const { lines, echo } = await make();
      const heard = hearing();
      const dialing = await lines.dial(echo, heard);
      if (dialing.kind !== "open")
        throw new Error(`the line did not open: ${dialing.why}`);
      expect([
        dialing.line.send("one"),
        dialing.line.send(Uint8Array.of(1, 2, 3)),
        dialing.line.send("two"),
      ]).toEqual([true, true, true]);
      expect(await heard.heardAll(3)).toEqual([
        "text one",
        "bytes 1,2,3",
        "text two",
      ]);
      dialing.line.close(1000, "done");
    });

    test("a line the far end closes is heard closed with its code and reason, and takes nothing after", async () => {
      const { lines, echo } = await make();
      const heard = hearing();
      const dialing = await lines.dial(echo, heard);
      if (dialing.kind !== "open")
        throw new Error(`the line did not open: ${dialing.why}`);
      dialing.line.send(LINE_ECHO_CLOSE);
      expect(await heard.ended).toEqual({
        code: LINE_ECHO_CODE,
        reason: LINE_ECHO_REASON,
      });
      expect(dialing.line.send("late")).toBe(false);
    });

    test("a line this end closes takes nothing after", async () => {
      const { lines, echo } = await make();
      const heard = hearing();
      const dialing = await lines.dial(echo, heard);
      if (dialing.kind !== "open")
        throw new Error(`the line did not open: ${dialing.why}`);
      dialing.line.close(1000, "done");
      await heard.ended;
      expect(dialing.line.send("late")).toBe(false);
    });

    test("a line that opened is not closed by a stop that comes after", async () => {
      const { lines, echo } = await make();
      const heard = hearing();
      const stop = new AbortController();
      const dialing = await lines.dialUntil(echo, heard, stop.signal);
      if (dialing.kind !== "open")
        throw new Error(`the line did not open: ${dialing.why}`);
      stop.abort();
      expect(dialing.line.send("still here")).toBe(true);
      expect(await heard.heardAll(1)).toEqual(["text still here"]);
      dialing.line.close(1000, "done");
    });

    test("a dial stopped before it is made reaches nobody", async () => {
      const { lines, echo } = await make();
      const heard = hearing();
      const dialing = await lines.dialUntil(echo, heard, AbortSignal.abort());
      expect([dialing.kind, heard.heard]).toEqual(["unreachable", []]);
    });

    test("an address nothing answers is unreachable", async () => {
      const { lines, nothing } = await make();
      expect((await lines.dial(nothing, hearing())).kind).toBe("unreachable");
    });
  });
};

const isReading = (value: number | null): boolean =>
  value === null || (Number.isFinite(value) && value >= 0);

export const gaugesContract = (adapter: string, make: () => Gauges): void => {
  describe(`${adapter} gauges`, () => {
    test("the heap in use reads as bytes or as unknown, and never throws", () => {
      const gauges = make();
      const read = gauges.heapBytes();
      expect(isReading(read)).toBe(true);
    });

    test("the main thread's CPU time reads as milliseconds or as unknown, never throws, and never runs backwards", () => {
      const gauges = make();
      const first = gauges.cpuMs();
      const second = gauges.cpuMs();
      expect([isReading(first), isReading(second)]).toEqual([true, true]);
      if (first !== null && second !== null)
        expect(second).toBeGreaterThanOrEqual(first);
    });
  });
};

export type DatabasesSubject = {
  readonly databases: Databases;
  readonly files: Files;
  readonly root: string;
};

const NOTE = {
  sql: "create table if not exists note (word text not null)",
  parameters: [],
};
const NOTED = (word: string) => ({
  sql: "insert into note (word) values (?)",
  parameters: [word],
});
const NOTES = { sql: "select word from note order by word", parameters: [] };

const unreadableAs = (work: () => unknown): string => {
  try {
    work();
    return "answered";
  } catch (error) {
    return error instanceof DatabaseError ? error.kind : "thrown";
  }
};

export const databasesContract = (
  adapter: string,
  make: () => Promise<DatabasesSubject>,
): void => {
  describe(`${adapter} databases`, () => {
    test("what one opening writes, the next opening of the same path reads", async () => {
      const { databases, root } = await make();
      const first = databases.open(`${root}/notes.db`);
      first.run(NOTE);
      first.run(NOTED("kept"));
      first.close();
      const again = databases.open(`${root}/notes.db`);
      expect(again.rows(NOTES)).toEqual([{ word: "kept" }]);
      again.close();
    });

    test("work that throws inside atomically leaves none of its writes, and the throw reaches the caller", async () => {
      const { databases, root } = await make();
      const database = databases.open(`${root}/notes.db`);
      database.run(NOTE);
      database.atomically(() => database.run(NOTED("before")));
      expect(() =>
        database.atomically(() => {
          database.run(NOTED("half"));
          throw new Error("the work stopped");
        }),
      ).toThrow("the work stopped");
      database.close();
      const again = databases.open(`${root}/notes.db`);
      expect(again.rows(NOTES)).toEqual([{ word: "before" }]);
      again.close();
    });

    test("a copy made into a folder not there yet holds what was there when it was made, and later writes stay out of it", async () => {
      const { databases, root } = await make();
      const database = databases.open(`${root}/notes.db`);
      database.run(NOTE);
      database.run(NOTED("a"));
      database.copyTo(`${root}/kept/notes.db`);
      database.run(NOTED("b"));
      database.close();
      const copy = databases.open(`${root}/kept/notes.db`);
      expect(copy.rows(NOTES)).toEqual([{ word: "a" }]);
      copy.close();
    });

    test("a copy over a file already there is refused, and the file keeps its bytes", async () => {
      const { databases, files, root } = await make();
      await files.writePrivate(`${root}/kept.db`, bytes("kept"));
      const database = databases.open(`${root}/notes.db`);
      const answer = unreadableAs(() => database.copyTo(`${root}/kept.db`));
      database.close();
      expect([
        answer,
        new TextDecoder().decode(await files.read(`${root}/kept.db`)),
      ]).toEqual(["other", "kept"]);
    });

    test("a copy of bytes that are not a database is refused as unreadable, and nothing is made where it would go", async () => {
      const { databases, files, root } = await make();
      await files.writePrivate(
        `${root}/notes.db`,
        bytes("these bytes were never a database, and no page of them reads"),
      );
      const database = databases.open(`${root}/notes.db`);
      const answer = unreadableAs(() =>
        database.copyTo(`${root}/kept/notes.db`),
      );
      database.close();
      expect([
        answer,
        (await files.kind(`${root}/kept/notes.db`)).kind,
      ]).toEqual(["unreadable", "missing"]);
    });

    test("bytes that are not a database read as unreadable, not as an empty one", async () => {
      const { databases, files, root } = await make();
      await files.writePrivate(
        `${root}/notes.db`,
        bytes("these bytes were never a database, and no page of them reads"),
      );
      const database = databases.open(`${root}/notes.db`);
      expect(unreadableAs(() => database.rows(NOTES))).toBe("unreadable");
      database.close();
    });

    test("an empty file opens as an empty database", async () => {
      const { databases, files, root } = await make();
      await files.writePrivate(`${root}/notes.db`, new Uint8Array());
      const database = databases.open(`${root}/notes.db`);
      database.run(NOTE);
      expect(database.rows(NOTES)).toEqual([]);
      database.close();
    });
  });
};

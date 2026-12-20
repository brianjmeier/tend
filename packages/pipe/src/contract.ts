import { describe, test } from "bun:test";

import {
  within,
  type MachineId,
  type Output,
  type Timers,
} from "../../world/src/index";
import { joined, LANES, type Channel, type Lane, type Pipe } from "./index";

export const WAIT_MS = 30_000;

export const QUIET_MS = 5 * 60_000;

export const SCRIPT =
  "printf 'tend-contract out\\n'\nprintf 'tend-contract err\\n' >&2\nexit 3\n";

export type PipeSubject = {
  readonly pipe: Pipe;
  readonly echo: MachineId;
  readonly clock: Timers;
  pass(ms: number): Promise<void>;
};

export type Landed = { readonly bytes: Uint8Array; readonly mode: number };

export type HandSubject = {
  readonly pipe: Pipe;
  readonly machine: MachineId;
  readonly cut: MachineId;
  readonly folder: string;
  readonly clock: Timers;
  read(path: string): Promise<Landed | null>;
  list(folder: string): Promise<readonly string[]>;
};

export type ShellSubject = {
  readonly pipe: Pipe;
  readonly sh: MachineId;
  readonly clock: Timers;
};

const encoded = (words: string): Uint8Array => new TextEncoder().encode(words);
const decoded = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);

const fail = (why: string): never => {
  throw new Error(why);
};

const inTime = <T>(
  clock: Timers,
  answer: Promise<T>,
  late: string,
): Promise<T> =>
  within(clock, WAIT_MS, answer, () =>
    fail(`${late} within ${WAIT_MS / 1000} s`),
  );

type Reader = ReadableStreamDefaultReader<Uint8Array>;

const sendAll = async (
  channel: Channel,
  lane: Lane,
  chunks: readonly Uint8Array[],
): Promise<void> => {
  for (const chunk of chunks) {
    const sent = await channel.outgoing.send(chunk);
    if (sent.kind !== "sent")
      fail(`the ${lane} channel would not send: ${JSON.stringify(sent)}`);
  }
};

const roundTrip = async (
  channel: Channel,
  reader: Reader,
  lane: Lane,
  clock: Timers,
): Promise<void> => {
  const sent = [1, 2, 3].map((n) => encoded(`tend-contract ${n}\n`));
  await sendAll(channel, lane, sent);
  const wanted = decoded(joined(sent));
  let back = "";
  while (back.length < wanted.length) {
    const read = await inTime(
      clock,
      reader.read(),
      `the ${lane} channel sent nothing back`,
    );
    if (read.done) fail(`the ${lane} channel ended`);
    back += decoded(read.value ?? new Uint8Array());
  }
  if (back !== wanted)
    fail(
      `the ${lane} channel did not carry bytes whole and in order: ${JSON.stringify(back)}`,
    );
};

const rest = async (reader: Reader): Promise<Uint8Array> => {
  const chunks: Uint8Array[] = [];
  let read = await reader.read();
  while (!read.done) {
    chunks.push(read.value);
    read = await reader.read();
  }
  return joined(chunks);
};

const letGo = async (
  channel: Channel,
  reader: Reader,
  lane: Lane,
  clock: Timers,
): Promise<void> => {
  const last = encoded("tend-contract last\n");
  await sendAll(channel, lane, [last]);
  await channel.outgoing.close();
  const back = await inTime(
    clock,
    rest(reader),
    `the ${lane} channel did not end`,
  );
  if (decoded(back) !== decoded(last))
    fail(
      `the ${lane} channel ended without sending back what was sent: ${JSON.stringify(decoded(back))}`,
    );
};

const lane =
  (on: Lane) =>
  async ({ pipe, echo, clock, pass }: PipeSubject): Promise<void> => {
    const opened = await pipe.open(echo, on, null);
    if (opened.kind !== "opened")
      return fail(
        `the ${on} channel to ${echo} would not open: ${JSON.stringify(opened)}`,
      );
    const reader = opened.channel.incoming.getReader();
    await roundTrip(opened.channel, reader, on, clock);
    await pass(QUIET_MS);
    await roundTrip(opened.channel, reader, on, clock);
    await letGo(opened.channel, reader, on, clock);
  };

export const pipeClauses: Readonly<
  Record<string, (subject: PipeSubject) => Promise<void>>
> = Object.fromEntries(
  LANES.map((on) => [
    `the ${on} lane opens, carries bytes whole and in order, still does after a quiet spell longer than any request's deadline, and once the near end lets go it hears what it sent and then ends`,
    lane(on),
  ]),
);

const RAN: Output = {
  exit: { kind: "code", code: 3 },
  stdout: encoded("tend-contract out\n"),
  stderr: encoded("tend-contract err\n"),
};

const shown = (output: Output): string =>
  JSON.stringify({
    exit: output.exit,
    stdout: decoded(output.stdout),
    stderr: decoded(output.stderr),
  });

export const shellClauses: Readonly<
  Record<string, (subject: ShellSubject) => Promise<void>>
> = {
  "a script comes back as its shell ran it: what it printed on each stream, whole and apart, and how it ended, a script that fails answered and never a fault":
    async ({ pipe, sh, clock }) => {
      const ran = await inTime(
        clock,
        pipe.run(sh, encoded(SCRIPT), null),
        `the script run on ${sh} was not answered`,
      );
      if (ran.kind !== "ran")
        return fail(
          `the script run on ${sh} failed as ${JSON.stringify(ran)}, where a script that fails is answered`,
        );
      if (shown(ran.output) !== shown(RAN))
        fail(
          `the script run on ${sh} did not come back as its shell ran it: ${shown(ran.output)}`,
        );
    },
};

export const OWNER_ONLY = 0o600;

export const HANDED_BYTES = 300_000;

export const patterned = (length: number, seed: number): Uint8Array => {
  const bytes = new Uint8Array(length);
  let next = seed;
  for (let at = 0; at < length; at += 1) {
    next = (next * 1_103_515_245 + 12_345) % 2_147_483_648;
    bytes[at] = next % 256;
  }
  return bytes;
};

const same = (one: Uint8Array, other: Uint8Array): boolean =>
  one.length === other.length && one.every((byte, at) => byte === other[at]);

const handedTo = async (
  { pipe, clock }: HandSubject,
  machine: MachineId,
  bytes: Uint8Array,
  path: string,
): Promise<Awaited<ReturnType<Pipe["hand"]>>> =>
  inTime(
    clock,
    pipe.hand(machine, bytes, path, null),
    `the hand-over of ${path} to ${machine} was not answered`,
  );

const landedWhole = async (
  subject: HandSubject,
  path: string,
  bytes: Uint8Array,
): Promise<void> => {
  const landed = await subject.read(path);
  if (landed === null) return fail(`nothing landed at ${path}`);
  if (!same(landed.bytes, bytes))
    fail(
      `${path} landed with ${landed.bytes.length} bytes that are not the ${bytes.length} handed`,
    );
  if (landed.mode !== OWNER_ONLY)
    fail(
      `${path} landed with mode ${landed.mode.toString(8)}, where only its owner may use it (${OWNER_ONLY.toString(8)})`,
    );
};

const alone = async (
  subject: HandSubject,
  folder: string,
  names: readonly string[],
): Promise<void> => {
  const listed = [...(await subject.list(folder))].sort();
  if (JSON.stringify(listed) !== JSON.stringify(names))
    fail(
      `${folder} holds ${JSON.stringify(listed)}, where it should hold ${JSON.stringify(names)}`,
    );
};

export const handClauses: Readonly<
  Record<string, (subject: HandSubject) => Promise<void>>
> = {
  "a file handed lands whole at its path, in folders made for it, with a mode only its owner can use, and nothing else is left beside it":
    async (subject) => {
      const bytes = patterned(HANDED_BYTES, 7);
      const path = `${subject.folder}/made/for it/one.bin`;
      const handed = await handedTo(subject, subject.machine, bytes, path);
      if (handed.kind !== "handed")
        return fail(
          `the hand-over of ${path} failed as ${JSON.stringify(handed)}`,
        );
      await landedWhole(subject, path, bytes);
      await alone(subject, `${subject.folder}/made/for it`, ["one.bin"]);
    },
  "a file handed onto one already there replaces it whole": async (subject) => {
    const path = `${subject.folder}/again.bin`;
    const first = await handedTo(
      subject,
      subject.machine,
      patterned(HANDED_BYTES, 1),
      path,
    );
    const later = patterned(1_000, 2);
    const second = await handedTo(subject, subject.machine, later, path);
    if (first.kind !== "handed" || second.kind !== "handed")
      return fail(
        `a hand-over onto ${path} failed: ${JSON.stringify([first, second])}`,
      );
    await landedWhole(subject, path, later);
  },
  "a hand-over cut before the file is whole is answered as a fault, and nothing lands at its path or beside it":
    async (subject) => {
      const folder = `${subject.folder}/cut`;
      const path = `${folder}/part.bin`;
      const handed = await handedTo(
        subject,
        subject.cut,
        patterned(HANDED_BYTES, 3),
        path,
      );
      if (handed.kind === "handed")
        return fail(
          `a hand-over cut on its way to ${path} was answered handed`,
        );
      if ((await subject.read(path)) !== null)
        fail(`a cut hand-over left a file at ${path}`);
      const left = await subject.list(folder);
      if (left.length > 0)
        fail(`a cut hand-over left ${JSON.stringify(left)} beside ${path}`);
    },
  "a path that is not absolute is refused, and nothing is handed": async (
    subject,
  ) => {
    const handed = await handedTo(
      subject,
      subject.machine,
      patterned(10, 4),
      "relative/one.bin",
    );
    if (handed.kind !== "refused")
      fail(
        `a hand-over to a relative path was answered ${JSON.stringify(handed)}`,
      );
  },
};

const register = <S>(
  title: string,
  clauses: Readonly<Record<string, (subject: S) => Promise<void>>>,
  make: () => Promise<S>,
): void => {
  describe(title, () => {
    for (const [clause, check] of Object.entries(clauses)) {
      test(
        clause,
        async () => {
          await check(await make());
        },
        WAIT_MS * 2,
      );
    }
  });
};

export const pipeContract = (
  adapter: string,
  make: () => Promise<PipeSubject>,
): void => {
  register(`${adapter} pipe`, pipeClauses, make);
};

export const handContract = (
  adapter: string,
  make: () => Promise<HandSubject>,
): void => {
  register(`${adapter} hand-over`, handClauses, make);
};

export const shellContract = (
  adapter: string,
  make: () => Promise<ShellSubject>,
): void => {
  register(`${adapter} shell`, shellClauses, make);
};

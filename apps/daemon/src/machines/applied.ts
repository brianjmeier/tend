import {
  decodeWith,
  json,
  text,
  union,
  type Json,
} from "../../../../packages/protocol/src/index";
import {
  nameOf,
  type Files,
  type MachineId,
} from "../../../../packages/world/src/index";
import type { Answer } from "../link/index";
import type { Report } from "../scope/task";
import { singleFlight } from "../scope/serial";

export const REMEMBERED = 256;

export type Applied = {
  once(
    from: MachineId,
    id: string,
    run: () => Promise<Answer>,
  ): Promise<Answer>;
  running(): number;
};

export type AppliedOptions = {
  readonly files: Files;
  readonly under: string;
  readonly report: Report;
  readonly machine: MachineId;
};

export const cutOffWords = (machine: MachineId): string =>
  `it was cut off while it ran on ${machine}, so it may or may not have been applied, and Tend did not run it again: look on ${machine} before sending it again`;

const unbegunWords = (machine: MachineId): string =>
  `${machine} did not run it: it could not write down that it began it, so it could not be sure to run it only once; send it again`;

type Kept =
  | { readonly kind: "began"; readonly id: string }
  | { readonly kind: "answered"; readonly id: string; readonly answer: Json };

const kept = union<Kept>({
  began: { id: text },
  answered: { id: text, answer: json },
});

type Held = { readonly seq: number; readonly kept: Kept };

type Sender = { readonly held: Map<string, Held>; next: number };

const SEQ_FILE = /^(\d+)\.json$/;

const encoder = new TextEncoder();

const decoder = new TextDecoder();

export const appliedOn = (options: AppliedOptions): Applied => {
  const { files, under, report, machine } = options;
  const senders = new Map<string, Sender>();
  const { pending: runs, run: applyOnce } = singleFlight<string, Answer>();

  const pathOf = (from: string, seq: number): string =>
    `${under}/${from}/${seq}.json`;

  const senderOf = (from: string): Sender => {
    const found = senders.get(from);
    if (found !== undefined) return found;
    const fresh: Sender = { held: new Map(), next: 0 };
    senders.set(from, fresh);
    return fresh;
  };

  const readOne = async (path: string): Promise<Kept | null> => {
    const read = decodeWith(
      kept,
      JSON.parse(decoder.decode(await files.read(path))),
    );
    if (read.kind === "decoded") return read.value;
    report(
      `what was applied, kept at ${path}, does not read, so it is not remembered`,
      new Error(read.why),
    );
    return null;
  };

  const loadSender = async (folder: string): Promise<void> => {
    const from = nameOf(folder);
    const numbered = (await files.list(folder)).flatMap((path) => {
      const found = SEQ_FILE.exec(nameOf(path));
      return found === null ? [] : [{ path, seq: Number(found[1]) }];
    });
    const sender = senderOf(from);
    for (const { path, seq } of numbered.sort((a, b) => a.seq - b.seq)) {
      const one = await readOne(path);
      if (one !== null) sender.held.set(one.id, { seq, kept: one });
      sender.next = Math.max(sender.next, seq + 1);
    }
  };

  const loaded = (async (): Promise<void> => {
    if ((await files.kind(under)).kind === "missing") return;
    for (const folder of await files.list(under)) await loadSender(folder);
  })().catch((error: unknown) =>
    report(
      `what was applied for other machines, kept under ${under}, could not be read, so none of it is remembered`,
      error,
    ),
  );

  const written = (from: string, seq: number, one: Kept): Promise<void> =>
    files.writeAtomic(pathOf(from, seq), encoder.encode(JSON.stringify(one)));

  const began = async (from: MachineId, id: string): Promise<void> => {
    const sender = senderOf(from);
    const seq = sender.next;
    sender.next += 1;
    sender.held.set(id, { seq, kept: { kind: "began", id } });
    const dropped = [...sender.held].slice(
      0,
      Math.max(0, sender.held.size - REMEMBERED),
    );
    dropped.forEach(([old]) => sender.held.delete(old));
    await written(from, seq, { kind: "began", id });
    await Promise.all(
      dropped.map(([, held]) => files.remove(pathOf(from, held.seq))),
    );
  };

  const answered = async (
    from: MachineId,
    id: string,
    answer: Json,
  ): Promise<void> => {
    const sender = senderOf(from);
    const held = sender.held.get(id);
    if (held === undefined) return;
    const one: Kept = { kind: "answered", id, answer };
    sender.held.set(id, { seq: held.seq, kept: one });
    try {
      await written(from, held.seq, one);
    } catch (error) {
      report(
        `${id} from ${from} was applied, and this daemon could not keep that it was, so a restart would apply it again`,
        error,
      );
    }
  };

  const unbegun = async (from: MachineId, id: string): Promise<void> => {
    const sender = senderOf(from);
    const held = sender.held.get(id);
    if (held === undefined) return;
    sender.held.delete(id);
    await files
      .remove(pathOf(from, held.seq))
      .catch((error: unknown) =>
        report(
          `${id} from ${from} did not run, and this daemon could not forget that it began it, so a restart refuses it as cut off`,
          error,
        ),
      );
  };

  const ran = async (
    from: MachineId,
    id: string,
    run: () => Promise<Answer>,
  ): Promise<Answer> => {
    const marked = await began(from, id).then(
      () => true,
      (error: unknown) => {
        report(
          `${id} from ${from} was not run, since this daemon could not write down that it began it`,
          error,
        );
        return false;
      },
    );
    if (!marked) return { kind: "failed", why: unbegunWords(machine) };
    const answer = await run();
    if (answer.kind === "answered") await answered(from, id, answer.value);
    else await unbegun(from, id);
    return answer;
  };

  const once = async (
    from: MachineId,
    id: string,
    run: () => Promise<Answer>,
  ): Promise<Answer> => {
    await loaded;
    const known = senders.get(from)?.held.get(id);
    if (known?.kept.kind === "answered")
      return { kind: "answered", value: known.kept.answer };
    const key = `${from}/${id}`;
    const running = runs.get(key);
    if (running !== undefined) {
      await running.catch(() => undefined);
      return once(from, id, run);
    }
    if (known !== undefined)
      return { kind: "failed", why: cutOffWords(machine) };
    return applyOnce(key, () => ran(from, id, run));
  };

  return { once, running: () => runs.size };
};

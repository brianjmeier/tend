import {
  TendyId,
  idRefusalWords,
  isRecord,
  type Json,
} from "../../../../packages/protocol/src/index";
import { refusal, type Refusing } from "../../../../packages/tend/src/answers";
import type { Isolate, Isolated } from "../../../../packages/tend/src/ports";
import { wordsOf, type Tend } from "../../../../packages/tend/src/tend";
import {
  spawnFaultWords,
  type Exit,
  type Piped,
  type Processes,
} from "../../../../packages/world/src/index";
import { LineTooLong, linesOf } from "./lines";

export const ISOLATE_FLAG = "--tend-isolate";

export type IsolateCommand = {
  readonly program: string;
  readonly args: readonly string[];
};

export const SOURCE_BYTES = 256 * 1024;

export const MESSAGE_CHARACTERS = 64 * 1024;

export const CALLS_PER_RUN = 128;

export const DATA_KIB = 1024 * 1024;

const ERRORS_SHOWN = 2_048;

const LIMITED =
  'ulimit -d "$2" 2>/dev/null; ulimit -t "$1" && shift 2 && exec "$@"';

const cpuSecondsOf = (limitMs: number): number =>
  Math.ceil(limitMs / 1_000) + 1;

export const limitedCommand = (
  command: IsolateCommand,
  limitMs: number,
): readonly string[] => [
  "-c",
  LIMITED,
  "isolate",
  String(cpuSecondsOf(limitMs)),
  String(DATA_KIB),
  command.program,
  ...command.args,
];

const OWN_MAIL_ONLY =
  'a listener mails only its own Tendy, to wake it: reach another with call("messages.mail", { to, body }), which is judged as your own call';

type Bridged = (tend: Tend, given: readonly unknown[]) => Promise<Json>;

const textOf = (value: unknown, what: string): string => {
  if (typeof value !== "string")
    throw new Error(
      `${what} is text, not ${JSON.stringify(value) ?? "nothing"}`,
    );
  return value;
};

const jsonOf = (value: unknown): Json =>
  value === undefined ? null : (value as Json);

const BRIDGE: Readonly<Record<string, Bridged>> = {
  call: async (tend, [call, input]) =>
    tend.call(textOf(call, "a call's name"), jsonOf(input)),
  run: async (tend, [line]) => tend.run(textOf(line, "a command")),
  fetch: async (tend, [url]) => tend.fetch(textOf(url, "a web address")),
  mail: async (tend, [to, body]) => {
    const parsed = TendyId.parse(textOf(to, "whom mail goes to"));
    if (parsed.kind === "refused")
      throw new Error(
        `mail goes to a Tendy by its id: ${idRefusalWords(parsed.refusal)}`,
      );
    if (tend.caller.who.kind !== "tendy" || tend.caller.who.tendy !== parsed.id)
      throw new Error(OWN_MAIL_ONLY);
    return tend.mail(parsed.id, textOf(body, "a letter's body"));
  },
  "store.get": async (tend, [key]) =>
    tend.store.get(textOf(key, "a store's key")),
  "store.put": async (tend, [key, value]) =>
    tend.store.put(textOf(key, "a store's key"), jsonOf(value)),
  "store.remove": async (tend, [key]) =>
    tend.store.remove(textOf(key, "a store's key")),
  "store.keys": async (tend) => [...(await tend.store.keys())],
};

export const BRIDGE_NAMES: readonly string[] = Object.keys(BRIDGE);

const bridged = (
  tend: Tend,
  name: string,
  given: readonly unknown[],
): Promise<Json> => {
  const handler = Object.hasOwn(BRIDGE, name) ? BRIDGE[name] : undefined;
  if (handler === undefined)
    return Promise.reject(
      new Error(
        `${name} is not on the bridge: a source holds ${BRIDGE_NAMES.join(", ")}`,
      ),
    );
  return handler(tend, given);
};

type Heard =
  | {
      readonly t: "call";
      readonly id: number;
      readonly name: string;
      readonly args: readonly unknown[];
    }
  | { readonly t: "done"; readonly ok: true; readonly value: Json }
  | { readonly t: "done"; readonly ok: false; readonly message: string }
  | { readonly t: "unread"; readonly message: string };

const decoded = (line: string): Heard | null => {
  const parsed = ((): unknown => {
    try {
      return JSON.parse(line);
    } catch {
      return null;
    }
  })();
  if (!isRecord(parsed)) return null;
  if (
    parsed.t === "call" &&
    typeof parsed.id === "number" &&
    typeof parsed.name === "string" &&
    Array.isArray(parsed.args)
  )
    return { t: "call", id: parsed.id, name: parsed.name, args: parsed.args };
  if (parsed.t === "done" && parsed.ok === true && "value" in parsed)
    return { t: "done", ok: true, value: parsed.value as Json };
  if (
    parsed.t === "done" &&
    parsed.ok === false &&
    typeof parsed.message === "string"
  )
    return { t: "done", ok: false, message: parsed.message };
  if (parsed.t === "unread" && typeof parsed.message === "string")
    return { t: "unread", message: parsed.message };
  return null;
};

const turnedDown = (kind: Refusing, why: string): Isolated => ({
  kind: "refused",
  refusal: refusal(kind, why),
});

const crashed = (why: string): Isolated =>
  turnedDown("unreachable", `the source's run crashed: ${why}`);

const exitWords = (exit: Exit): string => {
  if (exit.kind === "code") return `exit ${exit.code}`;
  if (exit.kind === "signal") return `signal ${exit.signal}`;
  return exit.why;
};

const saidOf = (errors: Uint8Array): string => {
  const said = new TextDecoder().decode(errors).trim().slice(-ERRORS_SHOWN);
  return said === "" ? "" : `: ${said}`;
};

const encoder = new TextEncoder();

const ran = async (
  piped: Piped,
  source: string,
  tend: Tend,
  args: readonly Json[],
  limitMs: number,
): Promise<Isolated> => {
  const clock = tend.world.clock;
  const decided = Promise.withResolvers<Isolated>();
  let settled = false;
  let calls = 0;
  const finish = (isolated: Isolated): void => {
    if (settled) return;
    settled = true;
    clock.clearTimeout(timer);
    tend.signal.removeEventListener("abort", stop);
    decided.resolve(isolated);
  };
  const timer = clock.setTimeout(
    () =>
      finish(
        turnedDown(
          "unreachable",
          `the source ran past its ${limitMs / 1000} s, so it was stopped`,
        ),
      ),
    limitMs,
  );
  const stop = (): void =>
    finish(
      turnedDown(
        "gone",
        "the source was stopped before it answered: the call it ran for ended",
      ),
    );
  tend.signal.addEventListener("abort", stop, { once: true });
  const send = (line: string): Promise<void> =>
    piped.input
      .write(encoder.encode(`${line}\n`))
      .catch(() => finish(crashed("its channel closed before it answered")));
  const answer = async (
    id: number,
    name: string,
    given: readonly unknown[],
  ): Promise<void> => {
    const reply = await bridged(tend, name, given).then(
      (value) => ({ id, ok: true, value }),
      (error: unknown) => ({ id, ok: false, message: wordsOf(error) }),
    );
    if (!settled) await send(JSON.stringify(reply));
  };
  const heard = (line: string): void => {
    const message = decoded(line);
    if (message === null)
      return finish(crashed("it sent a message Tend cannot read"));
    if (message.t === "unread")
      return finish(
        turnedDown(
          "invalid",
          `the source does not read as a function: ${message.message}`,
        ),
      );
    if (message.t === "done")
      return finish(
        message.ok
          ? { kind: "answered", value: message.value }
          : turnedDown("unreachable", `the source threw: ${message.message}`),
      );
    calls += 1;
    if (calls > CALLS_PER_RUN)
      return finish(
        turnedDown(
          "unreachable",
          `the source made more than ${CALLS_PER_RUN} calls in one run, so the run was cut`,
        ),
      );
    void answer(message.id, message.name, message.args).catch(
      (error: unknown) =>
        finish(crashed(`Tend could not answer its call: ${wordsOf(error)}`)),
    );
  };
  const watch = async (): Promise<void> => {
    try {
      for await (const line of linesOf(piped.output, MESSAGE_CHARACTERS)) {
        if (!settled) heard(line);
      }
    } catch (error) {
      finish(
        error instanceof LineTooLong
          ? turnedDown("unreachable", error.message)
          : crashed(`Tend lost its output: ${wordsOf(error)}`),
      );
    }
    const exit = await piped.group.wait();
    finish(
      crashed(
        `it stopped (${exitWords(exit)}) before it answered${saidOf(piped.errors())}`,
      ),
    );
  };
  await send(JSON.stringify({ source, caller: tend.caller, args }));
  const watching = watch();
  const isolated = await decided.promise;
  await piped.group.kill();
  await watching;
  return isolated;
};

export const isolate = (
  processes: Processes,
  command: IsolateCommand,
): Isolate => ({
  run: async (source, tend, args, limitMs) => {
    const size = encoder.encode(source).byteLength;
    if (size > SOURCE_BYTES)
      return turnedDown(
        "invalid",
        `a source is at most ${SOURCE_BYTES / 1024} KiB, and this one is ${Math.ceil(size / 1024)} KiB`,
      );
    if (tend.signal.aborted)
      return turnedDown(
        "gone",
        "the source was not run: the call it was for has ended",
      );
    const started = await processes.pipe({
      program: "/bin/sh",
      args: limitedCommand(command, limitMs),
      cwd: "/",
      env: [],
      stdin: new Uint8Array(),
    });
    if (started.kind !== "started")
      return turnedDown(
        "unreachable",
        `the isolate did not start: ${spawnFaultWords(started)}`,
      );
    return ran(started.piped, source, tend, args, limitMs);
  },
});

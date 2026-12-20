import { runInNewContext } from "node:vm";

import { linesOf } from "./lines";

const REALM = String.raw`(() => {
  "use strict";
  for (const name of ["ShadowRealm", "console", "WebAssembly", "SharedArrayBuffer", "Atomics"]) delete globalThis[name];
  const parse = JSON.parse;
  const stringify = JSON.stringify;
  const create = Object.create;
  const freeze = Object.freeze;
  const keysOf = Object.keys;
  const apply = Reflect.apply;
  const then = Promise.prototype.then;
  const PromiseOf = Promise;
  const resolveOf = (value) => new PromiseOf((resolve) => resolve(value));
  const ErrorOf = Error;
  const StringOf = String;
  const FunctionOf = Function;
  const messageOf = (error) => {
    try { return error instanceof ErrorOf ? StringOf(error.message) : StringOf(error) } catch { return "the source threw a value that cannot be read" }
  };
  const frozen = (value) => {
    if (value !== null && typeof value === "object") {
      for (const key of keysOf(value)) frozen(value[key]);
      freeze(value);
    }
    return value;
  };
  return (send, start) => {
    const { source, caller, args } = parse(start);
    const pending = create(null);
    let next = 0;
    const bridge = (name) => (...given) => new PromiseOf((resolve, reject) => {
      let line;
      try { line = stringify({ t: "call", id: next + 1, name, args: given }) } catch (error) { reject(new ErrorOf(name + " takes JSON: " + messageOf(error))); return }
      next += 1;
      pending[next] = { resolve, reject };
      send(line);
    });
    const tend = freeze({
      caller: frozen(caller),
      call: bridge("call"),
      run: bridge("run"),
      fetch: bridge("fetch"),
      mail: bridge("mail"),
      store: freeze({ get: bridge("store.get"), put: bridge("store.put"), remove: bridge("store.remove"), keys: bridge("store.keys") }),
    });
    const settle = (line) => {
      const message = parse(line);
      const waiting = pending[message.id];
      if (waiting === undefined) return;
      delete pending[message.id];
      if (message.ok) waiting.resolve(message.value);
      else waiting.reject(new ErrorOf(message.message));
    };
    const done = (value) => {
      let line;
      try { line = stringify({ t: "done", ok: true, value: value === undefined ? null : value }) } catch (error) { line = stringify({ t: "done", ok: false, message: "its answer is not JSON: " + messageOf(error) }) }
      send(line);
    };
    const threw = (error) => send(stringify({ t: "done", ok: false, message: messageOf(error) }));
    let run;
    try { run = FunctionOf('"use strict";\nreturn (' + source + "\n);")() } catch (error) { send(stringify({ t: "unread", message: messageOf(error) })); return settle }
    if (typeof run !== "function") { send(stringify({ t: "unread", message: "it is not a function: write it as async (tend, ...args) => ..." })); return settle }
    let ran;
    try { ran = resolveOf(apply(run, undefined, [tend, ...args])) } catch (error) { threw(error); return settle }
    apply(then, ran, [done, threw]);
    return settle;
  };
})()`;

type Settle = (line: string) => void;

type Begin = (send: (line: string) => void, start: string) => Settle;

export const runIsolateChild = async (
  input: ReadableStream<Uint8Array>,
  write: (line: string) => void,
): Promise<void> => {
  const send = (line: string): void => {
    if (typeof line !== "string") return;
    try {
      write(`${line}\n`);
    } catch {
      return;
    }
  };
  let settle: Settle | null = null;
  for await (const line of linesOf(input, Number.POSITIVE_INFINITY)) {
    if (settle === null) {
      const begin = runInNewContext(REALM, Object.create(null)) as Begin;
      settle = begin(send, line);
    } else {
      try {
        settle(line);
      } catch {
        send(
          JSON.stringify({
            t: "done",
            ok: false,
            message: "the source could not take an answer",
          }),
        );
      }
    }
  }
};

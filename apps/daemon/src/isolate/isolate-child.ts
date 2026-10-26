import { runInNewContext } from "node:vm"

import { linesOf } from "./isolate-lines"

const REALM = String.raw`(() => {
  "use strict";
  for (const name of ["ShadowRealm", "console", "WebAssembly", "SharedArrayBuffer", "Atomics"]) delete globalThis[name];
  const parse = JSON.parse;
  const stringify = JSON.stringify;
  const create = Object.create;
  const freeze = Object.freeze;
  const apply = Reflect.apply;
  const then = Promise.prototype.then;
  const PromiseOf = Promise;
  const ErrorOf = Error;
  const StringOf = String;
  const AsyncFunction = (async () => {}).constructor;
  const messageOf = (error) => {
    try { return error instanceof ErrorOf ? StringOf(error.message) : StringOf(error) } catch { return "The run threw a value that cannot be read." }
  };
  return (send, source, names) => {
    const pending = create(null);
    let next = 0;
    const api = create(null);
    for (const name of parse(names)) {
      api[name] = (...args) => new PromiseOf((resolve, reject) => {
        next += 1;
        const line = stringify({ t: "call", id: next, name, args });
        pending[next] = { resolve, reject };
        send(line);
      });
    }
    freeze(api);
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
      try { line = stringify({ t: "done", ok: true, value: value === undefined ? null : value }) } catch (error) { line = stringify({ t: "done", ok: false, message: "The answer is not JSON: " + messageOf(error) }) }
      send(line);
    };
    const threw = (error) => send(stringify({ t: "done", ok: false, message: messageOf(error) }));
    let body;
    try { body = new AsyncFunction("api", '"use strict";\n' + source) } catch (error) { threw(error); return settle }
    apply(then, body(api), [done, threw]);
    return settle;
  };
})()`

type Settle = (line: string) => void
type Start = (send: (line: string) => void, source: string, names: string) => Settle

/** The child side of an isolate: the source runs in a fresh realm that holds
 *  only the language's own intrinsics, and reaches out only through `send`. */
export const runIsolateChild = async (input: ReadableStream<Uint8Array>, write: (line: string) => void): Promise<void> => {
  const send = (line: string) => { if (typeof line === "string") write(`${line}\n`) }
  let settle: Settle | undefined
  for await (const line of linesOf(input, Number.POSITIVE_INFINITY)) {
    if (settle === undefined) {
      const start = JSON.parse(line) as { source: string; names: string[] }
      const begin = runInNewContext(REALM, Object.create(null)) as Start
      settle = begin(send, start.source, JSON.stringify(start.names))
    } else {
      try { settle(line) } catch { send(JSON.stringify({ t: "done", ok: false, message: "The run could not take an answer." })) }
    }
  }
}

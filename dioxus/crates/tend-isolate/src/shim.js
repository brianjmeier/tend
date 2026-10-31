// Tend's side of the isolate, run by Bun (F10). The first line on stdin is { source }; the source is
// the body of an async function run in a fresh realm holding only the language's own intrinsics
// and agent, parallel, pipeline, phase and call, which reach Tend only as lines on stdout. Each
// later line on stdin is { id, answer }, the answer to the call with that id.
const REALM = String.raw`(() => {
  "use strict";
  for (const name of ["ShadowRealm", "console", "WebAssembly", "SharedArrayBuffer", "Atomics"]) delete globalThis[name];
  const parse = JSON.parse;
  const stringify = JSON.stringify;
  const create = Object.create;
  const PromiseOf = Promise;
  const ErrorOf = Error;
  const StringOf = String;
  const AsyncFunction = (async () => {}).constructor;
  const messageOf = (error) => {
    try { return error instanceof ErrorOf ? StringOf(error.message) : StringOf(error) } catch { return "the run threw a value that cannot be read" }
  };
  return (send, source) => {
    const pending = create(null);
    let next = 0;
    const ask = (message) => new PromiseOf((resolve, reject) => {
      next += 1;
      message.id = next;
      pending[next] = { resolve, reject };
      send(stringify(message));
    });
    const settle = (line) => {
      const reply = parse(line);
      const waiting = pending[reply.id];
      if (waiting === undefined) return;
      delete pending[reply.id];
      const answer = reply.answer;
      if (answer.done !== undefined) waiting.resolve(answer.done);
      else if (answer.refused !== undefined) waiting.reject(new ErrorOf(answer.refused.why));
      else waiting.reject(new ErrorOf("queued: it waits for " + answer.queued.waitsFor));
    };
    const agent = (step) => ask({ t: "agent", scarf: StringOf(step.scarf), brief: StringOf(step.brief) });
    const call = (tool, input) => ask({ t: "call", tool: StringOf(tool), input: input === undefined ? {} : input });
    const phase = (name) => { send(stringify({ t: "phase", name: StringOf(name) })) };
    const parallel = (...thunks) => PromiseOf.all(thunks.map((thunk) => thunk()));
    const pipeline = async (...stages) => {
      let value = null;
      for (const stage of stages) value = await stage(value);
      return value;
    };
    const done = (value) => {
      let line;
      try { line = stringify({ t: "done", ok: true, value: value === undefined ? null : value }) } catch (error) { line = stringify({ t: "done", ok: false, message: "the answer is not JSON: " + messageOf(error) }) }
      send(line);
    };
    const threw = (error) => send(stringify({ t: "done", ok: false, message: messageOf(error) }));
    let body;
    try { body = new AsyncFunction("agent", "parallel", "pipeline", "phase", "call", '"use strict";\n' + source) } catch (error) { threw(error); return settle }
    body(agent, parallel, pipeline, phase, call).then(done, threw);
    return settle;
  };
})()`;

const { runInNewContext } = require("node:vm");
const lines = require("node:readline").createInterface({ input: process.stdin });
const send = (line) => { process.stdout.write(line + "\n") };
let settle;
lines.on("line", (line) => {
  if (settle === undefined) settle = runInNewContext(REALM, Object.create(null))(send, JSON.parse(line).source);
  else settle(line);
});
lines.on("close", () => process.exit(0));

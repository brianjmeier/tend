// Tend's side of the isolate (F10), evaluated once in a fresh QuickJS context that holds only the
// language's own intrinsics. It is a function of send and source: the source runs as the body of an
// async function given agent, parallel, pipeline, phase and call, which reach Tend only as lines
// handed to send. It returns settle, which takes { id, answer }, the answer to the call with that id.
((send, source) => {
  "use strict";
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
  const pending = create(null);
  let next = 0;
  let heard = 0;
  const ask = (message) => new PromiseOf((resolve, reject) => {
    next += 1;
    message.id = next;
    pending[next] = { resolve, reject, step: message.t === "agent" };
    send(stringify(message));
  });
  const settle = (line) => {
    const reply = parse(line);
    const waiting = pending[reply.id];
    if (waiting === undefined) return;
    delete pending[reply.id];
    if (waiting.step) heard += 1;
    const answer = reply.answer;
    if (answer.done !== undefined) waiting.resolve(answer.done);
    else if (answer.refused !== undefined) waiting.reject(new ErrorOf(answer.refused.why));
    else waiting.reject(new ErrorOf("queued: it waits for " + answer.queued.waitsFor));
  };
  const agent = (step) => ask({
    t: "agent",
    scarf: StringOf(step.scarf),
    brief: StringOf(step.brief),
    model: step.model === undefined ? null : StringOf(step.model),
    schema: step.schema === undefined ? null : step.schema,
    heard,
  });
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
})

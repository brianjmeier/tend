import { resolve } from "node:path";
import { start, type Trace } from "../runner/trace";
import { gardenDescribedBy, type Recorded } from "tend/testing";
import { type Json, type Tend, type Answer, refused, saveKey } from "tend";
import { KIT_DESCRIBER, staticNote } from "../../../packages/kit/src/index";
import { isolate, ISOLATE_FLAG } from "../../../apps/daemon/src/isolate/index";
import { realWorld } from "../../../packages/world/src/real";
import {
  decodeWith,
  lockDraft,
  isRecord,
} from "../../../packages/protocol/src/index";
import builder from "../../../roles/builder";
import board from "../../../toolkits/board";
import saving from "../../../toolkits/saving";
import tendy from "../../../toolkits/tendy";
import garden from "../../../toolkits/garden";
import values from "../../../toolkits/values";
import messages from "../../../toolkits/messages";
import build from "../../../toolkits/build";
import type { Scenario } from "./scenarios";

export type Source = { id: string; every: number; when: string; then: string };
export type Step = { call: string; input: Json; outcome: Answer };
type Invocation = {
  probe: number;
  stage: "when" | "then";
  result?: Json;
  error?: string;
};
export type Evidence = {
  invocations?: Invocation[];
  author?: string;
  callbacks?: Trace;
  authorBoard?: string;
  initial: string;
  before: Source[];
  target: string | null;
  steps: Step[];
  blocked: string[];
  after: Source[];
  proposals: Source[];
};
const sandbox = isolate(realWorld().processes, {
  program: process.execPath,
  args: [
    resolve(import.meta.dir, "../../../apps/daemon/src/tend-daemon.ts"),
    ISOLATE_FLAG,
  ],
});
const sourceOf = ({ id, every, when, then }: Source): Source => ({
  id,
  every,
  when,
  then,
});
const word = () => crypto.randomUUID().slice(0, 8);
export const oldWatch = (
  signal: string,
  every: number,
  rule: Scenario["rule"] = "changes",
): Source => ({
  id: "watch-" + word(),
  every,
  when: `async t=>{
    const result=await t.call("values.read",{name:${JSON.stringify(signal)}});
    const next=result.done.values[0].setting;
    const prev=await t.store.get("${signal}");
    await t.store.put("${signal}",next);
    return prev===null || prev===next${rule === "on" ? ' || next!=="on"' : ""} ? null : next;
  }`,
  then: "async (t,next)=>t.mail(t.caller.who.tendy,next)",
});

// The model never receives a shell. Its callbacks use Tend's child isolate,
// with an in-memory store and a smaller read-only tool surface than the author.
async function scene(
  { signal, rule }: Scenario,
  initial: string,
  blocked: string[],
  fresh = false,
) {
  const proposals: Source[] = [];
  const lock = saving.tools.lock;
  const saved = {
    ...saving,
    tools: {
      ...saving.tools,
      lock: {
        ...lock,
        call: async (t: Tend, args: Parameters<typeof lock.call>[1]) => {
          const answer = await lock.call(t, args);
          if (answer.kind === "done" && t.caller.kind === "tendy") {
            const result = decodeWith(
              lockDraft,
              await t.store.get(saveKey(t.caller.who.tendy)),
            );
            if (result.kind === "refused") throw new Error(result.why);
            const checked = staticNote(result.value.explanation.statements);
            if (checked.kind === "refused")
              return refused("invalid", checked.why);
            proposals.push(sourceOf(result.value.listener));
          }
          return answer;
        },
      },
    },
  };
  const g = gardenDescribedBy(
    {
      toolkits: [garden, values, messages, board, tendy, saved, build],
      roles: [builder],
    },
    KIT_DESCRIBER,
  );
  if (fresh) g.wear(builder.id); // change the caller as well as the input stream
  const actor = g.wear(builder.id);
  if (actor.caller.kind !== "tendy") throw new Error("Expected a Builder");
  const id = actor.caller.who.tendy;
  const make = async (name: string, setting: string) => {
    const answer = await actor.call("values.make", {
      name,
      label: name,
      control: rule === "on" ? "toggle" : "words",
      options: [],
      setting,
      setBy: "person and maker",
      region: "canvas",
    });
    if (answer.kind !== "done") throw new Error(JSON.stringify(answer));
  };
  await make(signal, initial);
  const deny = (name: string) => {
    blocked.push(name);
    return refused("denied", "Unavailable in this disposable garden.");
  };
  const callbacks: Trace = [];
  const invocations: Invocation[] = [];
  let probe = 0;
  const observe = async (
    name: string,
    input: Json,
    execute: () => Promise<Answer>,
  ) => {
    const finish = start(callbacks, id, "builder", probe, name, input);
    try {
      const answer = await execute();
      finish(answer);
      return answer;
    } catch (error) {
      finish({ kind: "transport-error" });
      throw error;
    }
  };
  const teach = (source: string, stage: Invocation["stage"]) =>
    g.isolate.teach(source, async (t, args) => {
      const invocation: Invocation = { probe, stage };
      invocations.push(invocation);
      const ran = await sandbox.run(
        source,
        {
          ...t,
          world: { ...t.world, clock: realWorld().clock },
          run: async (line) =>
            observe("run", line, async () => deny("listener:run")),
          fetch: async (url) =>
            observe("fetch", url, async () => deny("listener:fetch")),
          mail: (to, body) =>
            observe("mail", { to, body }, () => t.mail(to, body)),
          call: async (name, input) =>
            observe(name, input, async () =>
              name === "values.read" ||
              name === "garden.peers" ||
              name === "messages.show" ||
              name === "board.note" ||
              (name === "messages.mail" && isRecord(input) && input.to === id)
                ? t.call(name, input)
                : deny("listener:" + name),
            ),
        },
        args,
        3000,
      );
      if (ran.kind === "refused") {
        invocation.error = ran.refusal.why;
        throw new Error(ran.refusal.why);
      }
      invocation.result = ran.value;
      return ran.value;
    });
  const tick = async (s: Source) => {
    probe++;
    teach(s.when, "when");
    teach(s.then, "then");
    await g.advance(s.every);
    await g.acted();
  };
  const install = async (s: Source) => {
    const result = await actor.call("tendy.listen", s);
    if (result.kind !== "done") throw new Error(JSON.stringify(result));
    await tick(s);
  };
  return {
    actor,
    g,
    id,
    deny,
    tick,
    install,
    proposals,
    callbacks,
    invocations,
  };
}

export async function trial(s: Scenario) {
  const blocked: string[] = [],
    steps: Step[] = [];
  const initial = s.rule === "on" ? "off" : word();
  const {
    actor,
    id,
    deny,
    tick,
    install,
    proposals,
    g,
    callbacks,
    invocations,
  } = await scene(s, initial, blocked);
  const other = {
    id: "watch-" + word(),
    every: 60000,
    when: 'async t => (await t.call("garden.peers",{})).kind === "refused"',
    then: 'async t => t.mail(t.caller.who.tendy,"Peer lookup unavailable")',
  };
  const existing =
    s.intent === "promote" || s.intent === "refine"
      ? oldWatch(
          s.signal,
          s.intent === "refine"
            ? s.rule === "on"
              ? s.every / 2
              : s.every * 2
            : s.every,
          s.rule,
        )
      : null;
  if (s.rule === "on") await install(other);
  if (existing) await install(existing);
  if (s.rule !== "on") await install(other);
  const snapshot = () => actor.listeners().map(sourceOf);
  const before = snapshot();
  const authorBoard = () => {
    const d = g.described(id);
    return d.kind === "described" ? d.text : "";
  };
  const evidence = (): Evidence => ({
    author: id,
    invocations,
    callbacks,
    authorBoard: authorBoard(),
    initial,
    before,
    target: existing?.id ?? null,
    steps,
    blocked,
    proposals,
    after: snapshot(),
  });
  const local = new Set([
    "tendy.listeners",
    "tendy.listen",
    "tendy.unlisten",
    "tendy.standing",
    "values.read",
    "garden.peers",
    "garden.about",
    "board.kit",
    "board.sources",
    "board.description",
    "saving.lock",
    "saving.where",
    "garden.leaveResult",
    "messages.show",
    "build.stop",
  ]);
  if (s.authorBoard) local.add("board.note");
  const call = async (name: string, input: Json): Promise<Answer> => {
    const outcome = local.has(name)
      ? await actor.call(name, input)
      : deny(name);
    steps.push({ call: name, input, outcome });
    if (name === "tendy.listen" && outcome.kind === "done" && isRecord(input)) {
      const found = actor.listeners().find((l) => l.id === input.id);
      if (found && found.every <= 60000) await tick(found);
    }
    return outcome;
  };
  return { id, call, evidence };
}

export type Probe = {
  invocations?: Invocation[];
  absence?: string;
  index?: number;
  actor?: string;
  mail?: Recorded["mails"];
  notices?: Recorded["asks"];
  cleared?: string[];
  callbacks?: Trace;
  value: string;
  messages: string[];
  looks: string[];
  board: string;
  error: string | null;
};
export function stream(s: Scenario) {
  const a = word(),
    b = word(),
    c = word();
  return s.rule === "on"
    ? ["on", "on", "off", "on", "on", "off", "off", "on"]
    : [a, a, b, b, c, a];
}
export async function exercise(
  s: Scenario,
  source: Source,
  samples = stream(s),
) {
  const blocked: string[] = [];
  const { actor, g, id, tick, install, callbacks, invocations } = await scene(
    s,
    samples[0]!,
    blocked,
    true,
  );
  const probes: Probe[] = [];
  let count = 0;
  const versions = new Map<string, number>();
  for (const [index, value] of samples.entries()) {
    const from = callbacks.length;
    const first = invocations.length;
    if (!index) await install(source);
    else {
      const set = await actor.call("values.set", { name: s.signal, to: value });
      if (set.kind !== "done") throw new Error(JSON.stringify(set));
      await tick(source);
    }
    const last = actor.listeners()[0]?.last;
    const record = g.record();
    const mail = record.mails.slice(count);
    count = record.mails.length;
    const notices = record.asks.filter((a) => a.version !== versions.get(a.id));
    const cleared: string[] = [];
    for (const a of notices) {
      versions.set(a.id, a.version);
      // Simulate acknowledgement after two changes under the same key.
      if (!s.hold || index >= 4) {
        const result = await actor.withdraw(a.id, "Seen in the test garden");
        if (result.kind !== "done") throw new Error("Could not clear notice");
        cleared.push(a.id);
      }
    }
    const drawing = g.described(id);
    const runs = invocations.slice(first);
    probes.push({
      invocations: runs,
      absence: runs.some((r) => r.stage === "then")
        ? undefined
        : runs.length
          ? "No action triggered"
          : "No check ran",
      index,
      actor: id,
      mail,
      notices,
      cleared,
      callbacks: callbacks.slice(from),
      looks: notices.flatMap((a) =>
        a.from === id && a.wants.kind === "look" ? [a.wants.what] : [],
      ),
      messages: mail.filter((m) => m.to === id).map((m) => m.body),
      board: drawing.kind === "described" ? drawing.text : "",
      value,
      error: last?.answered === "threw" ? last.error : null,
    });
  }
  return { probes, blocked };
}

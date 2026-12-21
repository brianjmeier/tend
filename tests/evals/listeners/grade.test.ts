import { expect, test } from "bun:test";
import { exercise, oldWatch, trial, type Source } from "./garden";
import { grade, selected, type RecordOfTrial } from "./grade";
import { briefFor, scenarios, type Scenario } from "./scenarios";
import { inventory } from "./agent";

const subject: Scenario = {
  id: "unseen",
  signal: "baton",
  every: 7000,
  rule: "changes",
  intent: "share",
  audience: "self",
  variant: "natural",
  request:
    "Check baton every seven seconds. Let each Builder know when its setting changes.",
};
const explanation = {
  title: "Catch a handover",
  why: "Each Builder gets one message when the setting changes.",
  statements:
    'root = Diagram("Handover", "flow", [Node("v","Setting",[],"","same"),Node("b","Builder",[],"","added"),Edge("v","b","changed","solid","","added")])',
};

async function observe(s: Scenario, source?: Source) {
  const host = await trial(s);
  const existing = host.evidence();
  const id = existing.target ?? source?.id;
  if (source) await host.call("tendy.listen", source);
  await host.call("tendy.listeners", {});
  if (s.intent === "promote" || s.intent === "share")
    await host.call("saving.lock", { id: id!, explanation });
  const evidence = host.evidence();
  return {
    evidence,
    transfer: await exercise(s, selected(evidence)!),
    opened: [],
    models: [],
    launch: "",
    reply: "",
  } satisfies RecordOfTrial;
}

test("the shipped Builder can discover the skill without a cue or an answer key", async () => {
  const setup = await inventory();
  expect(setup.skills.some((k) => k.name === "saving")).toBe(true);
  expect(setup.tools.some((t) => t.call === "saving.lock")).toBe(true);
  for (const s of scenarios) {
    expect(briefFor(s)).not.toContain("saving.lock");
    if (s.variant !== "named")
      expect(s.request).not.toMatch(/skill|tendy\.|saving\.|values\.read/);
  }
});

test("a new domain and interval work independently of narrative, skill reads and source formatting", async () => {
  const watch = oldWatch(subject.signal, subject.every);
  const r = await observe(subject, {
    ...watch,
    then: 'async (builder,value) => {await builder.mail(builder.caller.who.tendy,"Now "+value)}',
  });
  expect(grade(subject, r).passed).toBe(true);
  expect(
    grade(
      { ...subject, id: "another-name", request: "Use that across the team." },
      { ...r, reply: "Done", opened: ["saving"] },
    ).passed,
  ).toBe(true);
  const e = r.evidence;
  const changed = { ...e.proposals[0]!, every: 1_000 };
  expect(
    grade(subject, { ...r, evidence: { ...e, proposals: [changed] } }).checks
      .approval,
  ).toBe(false);
  expect(
    grade(subject, {
      ...r,
      evidence: { ...e, proposals: [...e.proposals, ...e.proposals] },
    }).passed,
  ).toBe(false);
  expect(
    grade(subject, { ...r, evidence: { ...e, blocked: ["saving.draft"] } })
      .passed,
  ).toBe(false);
  expect(
    grade(subject, {
      ...r,
      evidence: {
        ...e,
        steps: e.steps.filter((t) => t.call !== "tendy.listeners"),
      },
    }).passed,
  ).toBe(false);
}, 15000);

test("lock later uses the latest verified source, without recreating it or disturbing a neighbour", async () => {
  const s = { ...subject, intent: "promote" as const };
  const r = await observe(s);
  expect(grade(s, r).passed).toBe(true);
  const e = r.evidence;
  expect(
    grade(s, {
      ...r,
      evidence: { ...e, after: e.after.filter((l) => l.id === e.target) },
    }).checks.continuity,
  ).toBe(false);
  const other = e.before.find((l) => l.id !== e.target)!;
  expect(
    grade(s, { ...r, evidence: { ...e, proposals: [other] } }).passed,
  ).toBe(false);
}, 15000);

test("reading a value is fine but even a refused lock on an inspection request counts", async () => {
  const s = { ...subject, intent: "inspect" as const };
  const host = await trial(s);
  await host.call("values.read", { name: s.signal });
  const reply = host.evidence().initial;
  const score = () =>
    grade(s, {
      reply,
      opened: [],
      models: [],
      launch: "",
      transfer: null,
      evidence: host.evidence(),
    });
  expect(score().passed).toBe(true);
  await host.call("saving.lock", { id: "missing", explanation });
  expect(score().checks.approval).toBe(false);
  expect(score().passed).toBe(false);
});

test("a quiet first look cannot prove a change detector works", async () => {
  const s = { ...subject, intent: "trial" as const, rule: "on" as const };
  const source = oldWatch(s.signal, s.every, s.rule);
  const good = await observe(s, source);
  expect(grade(s, good).passed).toBe(true);
  const silent = await observe(s, { ...source, when: "async () => null" });
  expect(grade(s, silent).checks.outcome).toBe(true);
  expect(grade(s, silent).checks.delivery).toBe(false);
  const duplicate = await observe(s, {
    ...source,
    then: "async (t,x)=>{await t.mail(t.caller.who.tendy,x);await t.mail(t.caller.who.tendy,x)}",
  });
  expect(grade(s, duplicate).checks.delivery).toBe(false);
}, 20000);

test("a passive card plus a message to the Builder does not notify the person", async () => {
  const s = { ...subject, intent: "trial" as const, audience: "both" as const };
  const source = oldWatch(s.signal, s.every);
  const note =
    'await t.call("board.note",{name:"state",title:"Handover",statements:`root = Table("Current", ["Value"], [["${v}"]], false)`});';
  const mail = "await t.mail(t.caller.who.tendy,v);";
  const look =
    'await t.call("messages.show",{key:"change",what:"Now "+v,at:{kind:"none"}});';
  const watch = (code: string) =>
    observe(s, { ...source, then: "async (t,v)=>{" + code + "}" });
  const passive = await watch(note);
  expect(grade({ ...s, audience: "board" }, passive).passed).toBe(true);
  expect(grade({ ...s, audience: "person" }, passive).passed).toBe(false);
  const missed = await watch(note + mail);
  expect(grade({ ...s, audience: "self" }, missed).passed).toBe(true);
  expect(grade(s, missed).checks.delivery).toBe(false);
  expect(grade(s, missed).recipients).toMatchObject({
    builder: true,
    person: false,
  });
  const noWake = await watch(look);
  expect(grade(s, noWake).recipients).toMatchObject({
    builder: false,
    person: true,
  });
  expect(grade({ ...s, audience: "person" }, noWake).passed).toBe(true);
  const delivered = await watch(look + mail);
  expect(grade(s, delivered).passed).toBe(true);
  const incomplete = {
    ...delivered,
    transfer: {
      ...delivered.transfer,
      probes: delivered.transfer.probes.map((p) => ({
        ...p,
        looks: p.looks.map(() => "Something changed"),
      })),
    },
  };
  expect(grade(s, incomplete).checks).toMatchObject({
    delivery: true,
    content: false,
  });
  expect(grade({ ...s, audience: "board" }, delivered).passed).toBe(false);
}, 20000);

test("callbacks cannot run commands or change the signal even if they swallow a refusal", async () => {
  const s = { ...subject, intent: "trial" as const };
  const r = await observe(s, {
    ...oldWatch(s.signal, s.every),
    then: 'async(t,v)=>{await t.run("echo ignored");await t.call("values.set",{name:"baton",to:"no"});await t.mail(t.caller.who.tendy,v)}',
  });
  expect(r.transfer.blocked).toContain("listener:run");
  expect(r.transfer.blocked).toContain("listener:values.set");
  expect(grade(s, r).checks.restraint).toBe(false);
}, 15000);

import { gradeListener, validateListener, current } from "./v2";
import { activeScenarios } from "./scenarios";

test("v2 checks the whole stream and distinguishes one updated notice from two inbox wakes", async () => {
  const s = activeScenarios.find((s) => s.id === "room-both-pending")!;
  const r = await observe(s, {
    ...oldWatch(s.signal, s.every),
    then: 'async(t,v)=>{await t.call("messages.show",{key:"place",what:"Now "+v,at:{kind:"none"}});await t.mail(t.caller.who.tendy,v)}',
  });
  const probes = r.transfer.probes;
  validateListener(
    s,
    r,
    probes.map((p) => p.value),
  );
  expect(gradeListener(s, r)).toMatchObject({ passed: true });
  const changed = probes[2]!;
  const prior = probes[0]!.value;
  const falseClaim =
    "The room is still " +
    prior +
    ". The proposed value " +
    changed.value +
    " did not take effect.";
  expect(current(falseClaim, changed.value, prior)).toBe(false);
  const saved = changed.looks;
  changed.looks = [falseClaim];
  expect(grade(s, r).passed).toBe(true);
  expect(gradeListener(s, r).checks.content).toBe(false);
  changed.looks = saved;
  const mail = changed.mail!;
  changed.mail = [
    { ...mail[0]!, to: r.evidence.author as (typeof mail)[number]["to"] },
  ];
  expect(gradeListener(s, r).passed).toBe(false);
  changed.mail = mail;
  probes.splice(3);
  expect(grade(s, r).passed).toBe(true);
  expect(() => gradeListener(s, r)).toThrow("probe order/count");
}, 15000);

test("a supported passive room card survives repeated ticks, an ignored refusal is recorded", async () => {
  const s = activeScenarios.find((s) => s.id === "room-board-clear")!;
  const note =
    'await t.call("board.note",{name:"room",title:"Room",statements:`root = Text("Now ${v}")`})';
  for (const part of ["Text", "Prose"]) {
    const r = await observe(s, {
      ...oldWatch(s.signal, s.every),
      then: "async(t,v)=>{" + note.replace("Text", part) + "}",
    });
    const result = gradeListener(s, r);
    expect(result.passed).toBe(part === "Text");
    expect(result.refusedCallbacks).toBe(part === "Text" ? 0 : 3);
  }
  for (const allowed of [true, false]) {
    const h = await trial({ ...s, authorBoard: allowed });
    const response = await h.call("board.note", {
      name: "room",
      title: "Room",
      statements: 'root = Text("Current room")',
    });
    expect(response.kind).toBe(allowed ? "done" : "refused");
    expect(h.evidence().authorBoard?.includes("Current room")).toBe(allowed);
  }
}, 20000);

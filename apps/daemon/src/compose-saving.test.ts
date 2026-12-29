import { afterEach, expect, test } from "bun:test";
import { cp, mkdir, readFile, writeFile, symlink } from "node:fs/promises";
import { existsSync } from "node:fs";
import {
  decodeWith,
  saveReview,
  SAVE_REVIEW,
  type Json,
} from "../../../packages/protocol/src/index";
import {
  ACCEPTANCE,
  FAKE_REPO,
  ROOT,
  SDK,
  PRESSER,
  cleanupScratch,
  farBuilder,
  rowsOf,
  sayOf,
  homeTendyIn,
  settingsCard,
  pressCard,
  firstData,
  letThroughOn,
  linkedPairWith,
  realBuild,
  rpcAnswer,
  scratch,
  until,
} from "./test-support/compose-harness";

afterEach(cleanupScratch);

const explanation = {
  title: "Add a lamp to the board",
  why: "Make the status of the current task visible at a glance.",
  statements:
    'root = Diagram("Task signal", "flow", [Node("task","Task",[],"","same"), Node("lamp","Lamp",[],"","added"),Edge("task","lamp","status","solid","","added")])',
};

const open = async () => {
  const code = await scratch(),
    folder = await scratch(),
    hand = await scratch();
  await cp(ACCEPTANCE, code, { recursive: true });
  await cp(ROOT + "/toolkits/saving", code + "/toolkits/saving", {
    recursive: true,
  });
  const role = code + "/roles/builder.ts";
  await writeFile(
    role,
    (await readFile(role, "utf8")).replace(
      '"shelf.put"',
      '"shelf.put", "saving.where", "saving.draft", "saving.propose"',
    ),
  );
  const copy = hand + "/Hx7Qa2Lm9P";
  for (const at of [folder, copy]) {
    await mkdir(at + "/toolkits", { recursive: true });
    await writeFile(at + "/toolkits/presser.ts", PRESSER);
  }
  await writeFile(
    hand + "/handed",
    `Hx7Qa2Lm9P\n${"a".repeat(64)}\n${folder}\n`,
  );
  const pair = await linkedPairWith(
    code,
    (under) => realBuild(under + "/builds", SDK),
    FAKE_REPO,
    "yolo",
    "dialing",
    hand,
  );
  try {
    const mac = pair.home;
    await letThroughOn(mac, "devbox");
    expect(
      (
        await rpcAnswer(mac, "settings.writeHere", mac.app, {
          id: "code.own",
          path: [],
          value: folder,
        })
      ).kind,
    ).toBe("done");
    const { token, far } = await farBuilder(pair, "yolo");
    const call = (call: string, input: Json = {}) =>
      rpcAnswer(pair.far(), "tools.call", token, { call, input });
    const where = await call("saving.where");
    expect(where).toMatchObject({
      kind: "done",
      done: {
        linked: {
          readOnly: copy,
          destination: folder,
          active: {
            role: "builder",
            safety: "yolo",
            listenerSwitch: "on",
            toolkits: expect.any(Array),
            listeners: expect.any(Array),
          },
        },
      },
    });
    const draft = await call("saving.draft");
    if (draft.kind !== "done") throw new Error(JSON.stringify(draft));
    const path = (draft.done.draft as { folder: string }).folder;
    const propose = async (files: string[]) => {
      const answer = await call("saving.propose", { files, explanation });
      if (answer.kind !== "done") throw new Error(JSON.stringify(answer));
      const shown = await until(
        async () =>
          (await firstData(mac)).data.asks.find(
            (a) => a.from === far && a.key === SAVE_REVIEW,
          ),
        (a) => !!a,
      );
      const input = { ask: shown!.id, version: shown!.version };
      const review = () => rpcAnswer(mac, "code.review", mac.app, input);
      const decide = (approval: string | null) =>
        rpcAnswer(mac, "code.decide", mac.app, { ...input, approval });
      return { review, decide, input };
    };
    return { pair, mac, folder, copy, path, call, propose };
  } catch (error) {
    await pair.stop();
    throw error;
  }
};

test("a linked Builder's board saves only the reviewed snapshot on the Mac, once", async () => {
  const { pair, mac, folder, copy, path, propose } = await open();
  try {
    const kit = "toolkits/lamp/index.ts",
      tests = "toolkits/lamp/index.test.ts";
    const lamp = PRESSER.replaceAll("presser", "lamp").replaceAll(
      "Presser",
      "Lamp",
    );
    await mkdir(path + "/toolkits/lamp");
    await writeFile(path + "/" + kit, lamp);
    await writeFile(path + "/" + tests, "// checks\n");
    const { review, decide, input } = await propose([kit, tests]);
    const result = await review();
    if (result.kind !== "done") throw new Error(JSON.stringify(result));
    const seen = decodeWith(saveReview, result.done.review);
    if (seen.kind === "refused") throw new Error(seen.why);
    expect(seen.value.explanation.title).toBe(explanation.title);
    expect(seen.value.explanation.statements).toContain(
      'Diagram("Task signal"',
    );
    expect(seen.value.edits).toEqual([
      { path: kit, before: null, after: lamp },
      { path: tests, before: null, after: "// checks\n" },
    ]);
    expect((await decide("another diff")).kind).toBe("refused");
    expect(
      (
        await rpcAnswer(pair.far(), "code.decide", pair.far().app, {
          ...input,
          approval: seen.value.approval,
        })
      ).kind,
    ).toBe("refused");
    expect(existsSync(folder + "/" + kit)).toBe(false);
    await writeFile(path + "/" + kit, "changed after review");
    expect(await decide(seen.value.approval)).toMatchObject({ kind: "done" });
    expect(await readFile(folder + "/" + kit, "utf8")).toBe(lamp);
    expect(await readFile(folder + "/" + tests, "utf8")).toBe("// checks\n");
    expect(existsSync(copy + "/" + kit)).toBe(false);
    expect((await decide(seen.value.approval)).kind).toBe("refused");
    expect(
      await rpcAnswer(mac, "code.yours", mac.app, { machine: "local" }),
    ).toMatchObject({
      kind: "current",
      toolkits: expect.arrayContaining(["Lamp"]),
    });
  } finally {
    await pair.stop();
  }
}, 30000);

test("a save still waits for the approval after the person writes to its Builder, and approving it saves the files", async () => {
  const { pair, mac, folder, path, propose } = await open();
  try {
    const kit = "toolkits/presser.ts";
    await writeFile(path + "/" + kit, PRESSER + "\n");
    const { review, decide } = await propose([kit]);
    const result = await review();
    if (result.kind !== "done") throw new Error(JSON.stringify(result));
    const seen = decodeWith(saveReview, result.done.review);
    if (seen.kind === "refused") throw new Error(seen.why);
    const builder = (await firstData(mac)).data.asks.find(
      (one) => one.key === SAVE_REVIEW,
    )!.from;
    await rpcAnswer(mac, "tendies.say", mac.app, {
      tendy: builder,
      words: "Does it work on a phone?",
      id: sayOf("phone"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      () => rowsOf(mac, builder),
      (rows) => rows.some((row) => row.kind === "person"),
    );
    expect(await decide(seen.value.approval)).toMatchObject({ kind: "done" });
    expect(await readFile(folder + "/" + kit, "utf8")).toBe(PRESSER + "\n");
  } finally {
    await pair.stop();
  }
}, 30000);

test("replacing a private draft keeps the source and retires the previous copy", async () => {
  const { pair, path, folder, call } = await open();
  try {
    const next = await call("saving.draft");
    expect(next.kind).toBe("done");
    expect(existsSync(path)).toBe(false);
    expect(await readFile(folder + "/toolkits/presser.ts", "utf8")).toBe(
      PRESSER,
    );
  } finally {
    await pair.stop();
  }
}, 30000);

test("drafts preserve a concurrent edit, refuse links and traversal and can be dropped", async () => {
  const { pair, folder, path, call, propose } = await open();
  try {
    const kit = "toolkits/presser.ts";
    await writeFile(path + "/" + kit, PRESSER + "\n");
    for (const files of [["toolkits/../file"], [kit, kit], ["/tmp/test.ts"]]) {
      expect((await call("saving.propose", { files, explanation })).kind).toBe(
        "refused",
      );
    }
    await symlink(folder + "/toolkits", path + "/toolkits/link");
    expect(
      (
        await call("saving.propose", {
          files: ["toolkits/link/presser.ts"],
          explanation,
        })
      ).kind,
    ).toBe("refused");
    const { review, decide } = await propose([kit]);
    const result = await review();
    if (result.kind !== "done") throw new Error(JSON.stringify(result));
    const seen = decodeWith(saveReview, result.done.review);
    if (seen.kind === "refused") throw new Error(seen.why);
    expect(seen.value.edits[0]?.before).toBe(PRESSER);
    await writeFile(folder + "/" + kit, PRESSER + "\n// mine");
    expect((await decide(seen.value.approval)).kind).toBe("refused");
    expect((await decide(null)).kind).toBe("done");
    expect(await readFile(folder + "/" + kit, "utf8")).toBe(
      PRESSER + "\n// mine",
    );
  } finally {
    await pair.stop();
  }
}, 30000);

test("a load failure rolls back additions and restores existing source", async () => {
  const { pair, folder, path, propose } = await open();
  try {
    const kit = "toolkits/presser.ts",
      extra = "toolkits/broken.ts";
    await writeFile(path + "/" + kit, PRESSER + "\n");
    await writeFile(path + "/" + extra, "export default {}");
    const { review, decide } = await propose([kit, extra]);
    const result = await review();
    if (result.kind !== "done") throw new Error(JSON.stringify(result));
    const seen = decodeWith(saveReview, result.done.review);
    if (seen.kind === "refused") throw new Error(seen.why);
    expect((await decide(seen.value.approval)).kind).toBe("refused");
    expect(await readFile(folder + "/" + kit, "utf8")).toBe(PRESSER);
    expect(existsSync(folder + "/" + extra)).toBe(false);
  } finally {
    await pair.stop();
  }
}, 30000);

test("Home proposes a toolkit once for all gardens and needs approval to widen the scope", async () => {
  const { daemon, call, shed } = await homeTendyIn();
  try {
    const carried = async () =>
      (
        await rpcAnswer(daemon, "tendies.carried", daemon.app, { tendy: shed })
      ).carried.filter(
        (one) => one.toolkit === "github" && one.from.kind === "garden",
      );
    expect(await carried()).toEqual([]);
    const single = { role: "builder", toolkit: "github" };
    expect((await call("settings.carry", single)).kind).toBe("done");
    const card = await settingsCard(daemon, daemon.home);
    expect(card.words[0]).toBe("Change toolkits in all gardens");
    expect(await carried()).toEqual([]);
    expect(
      (await call("settings.carry", { role: "*", toolkit: "github" })).kind,
    ).toBe("refused");
    expect((await pressCard(daemon, daemon.home, card.presses[0]!)).kind).toBe(
      "done",
    );
    expect((await carried()).map((one) => String(one.role))).toEqual([
      "builder",
    ]);
    expect(await call("settings.carry", single)).toMatchObject({
      kind: "done",
      done: { unchanged: expect.any(String) },
    });
    expect(
      (await call("settings.carry", { role: "*", toolkit: "github" })).kind,
    ).toBe("done");
    const all = await settingsCard(daemon, daemon.home);
    expect(all.words.join(" ")).toContain("Every role");
    expect((await pressCard(daemon, daemon.home, all.presses[0]!)).kind).toBe(
      "done",
    );
    const roles = (await carried()).map((line) => String(line.role));
    expect(roles).toContain("gardener");
    expect(roles.filter((role) => role === "builder")).toHaveLength(1);
    expect(roles).toContain("reviewer");
    expect(roles).not.toContain("safety-reviewer");
  } finally {
    await daemon.stop();
  }
}, 30000);

test("a Builder must explain its draft and a revised explanation invalidates the old approval", async () => {
  const { pair, folder, path, call, propose, mac } = await open();
  try {
    const file = "toolkits/presser.ts";
    const files = [file];
    await writeFile(path + "/" + file, PRESSER + "\n");
    const invalid: Json[] = [
      { files },
      { files, explanation: { ...explanation, why: "  " } },
      { files, explanation: { ...explanation, statements: " " } },
      {
        files,
        explanation: { ...explanation, statements: "root = UnknownPart()" },
      },
      {
        files,
        explanation: {
          ...explanation,
          statements: 'root = Press("Save","check",@Do("go"))',
        },
      },
      {
        files,
        explanation: {
          ...explanation,
          statements: 'Open("Home", "home", "home")',
        },
      },
      {
        files,
        explanation: {
          ...explanation,
          statements: 'Graph("Live", [["tendy","t-123",""]], [])',
        },
      },
      { files, explanation: { ...explanation, title: "T".repeat(91) } },
    ];
    for (const input of invalid) {
      expect((await call("saving.propose", input)).kind).toBe("refused");
    }
    const first = await propose(files);
    expect(
      (
        await call("saving.propose", {
          files,
          explanation: { ...explanation, statements: 'Decision("spoof", [])' },
        })
      ).kind,
    ).toBe("refused");
    const current = await first.review();
    if (current.kind !== "done") throw new Error(JSON.stringify(current));
    const old = decodeWith(saveReview, current.done.review);
    if (old.kind === "refused") throw new Error(old.why);
    const changed = {
      ...explanation,
      why: "The status must be visible before opening the task.",
    };
    expect(
      (await call("saving.propose", { files, explanation: changed })).kind,
    ).toBe("done");
    const next = await until(
      async () =>
        (await firstData(mac)).data.asks.find(
          (a) => a.id === first.input.ask && a.version !== first.input.version,
        ),
      (a) => !!a,
    );
    expect((await first.decide(old.value.approval)).kind).toBe("refused");
    const input = { ask: next!.id, version: next!.version };
    expect(
      (
        await rpcAnswer(mac, "code.decide", mac.app, {
          ...input,
          approval: old.value.approval,
        })
      ).kind,
    ).toBe("refused");
    expect(await readFile(folder + "/" + file, "utf8")).toBe(PRESSER);
    const latest = await rpcAnswer(mac, "code.review", mac.app, input);
    expect(latest).toMatchObject({
      kind: "done",
      done: { review: { explanation: { why: changed.why } } },
    });
  } finally {
    await pair.stop();
  }
}, 30000);

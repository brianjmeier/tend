import { afterEach, expect, test } from "bun:test";
import { cp, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { YES_OR_NO } from "../../../packages/programs/src/fake";
import { NONE } from "../../../packages/programs/src/index";
import {
  questionsOf,
  waitOf,
  type Call,
} from "../../../packages/protocol/src/index";
import { FAKE_START, manualClock } from "../../../packages/world/src/fake";
import { BEAT_MS } from "./loader/index";
import { fakeSecretStore } from "./settings/fake";
import {
  ACCEPTANCE,
  DEVBOX,
  FAKE_REPO,
  PRESSER,
  cleanupScratch,
  homeOf,
  imported,
  linkedPairWith,
  plainRole,
  postedOn,
  rowsOf,
  rpc,
  rpcAnswer,
  sayOf,
  scratch,
  until,
  type Daemon,
  type Restarting,
} from "./test-support/compose-harness";

afterEach(cleanupScratch);

const broken = PRESSER.replace("words: {}, ", "");
const personal = async () => {
  const code = await scratch();
  await cp(ACCEPTANCE, code, { recursive: true });
  const folder = await scratch();
  const entry = `${folder}/toolkits/presser.ts`;
  await mkdir(`${folder}/toolkits`);
  await writeFile(entry, PRESSER);
  const daemon = await postedOn(
    await scratch(),
    await scratch(),
    manualClock(FAKE_START),
    NONE,
    code,
    fakeSecretStore(),
  );
  const written = await rpcAnswer(daemon, "settings.writeHere", daemon.app, {
    id: "code.own",
    path: [],
    value: folder,
  });
  expect(written.kind).toBe("done");
  const loaded = await until(
    async () => {
      daemon.clock.advance(BEAT_MS);
      return rpcAnswer(daemon, "code.yours", daemon.app, { machine: "local" });
    },
    (seen) => seen.kind === "current" && seen.toolkits.includes("Presser"),
  );
  expect(loaded.kind).toBe("current");
  return { daemon, code, folder, entry, home: await homeOf(daemon) };
};

const notices = async (daemon: Daemon) =>
  (await rpcAnswer(daemon, "asks.list", daemon.app, {})).filter(
    (one) => one.askedBy === "reminder",
  );
const changed = (
  daemon: Restarting,
  ready: (asks: readonly Call[]) => boolean,
) =>
  until(async () => {
    daemon.clock.advance(BEAT_MS);
    return notices(daemon);
  }, ready);
const choose = (daemon: Restarting, ask: Call) =>
  rpc(daemon, "asks.answer", daemon.app, {
    ask: ask.id,
    version: ask.version,
    replies: [{ kind: "picked", labels: ["Ask Home"], words: "" }],
  });

test("a personal toolkit refusal offers one nonblocking request, sends only on Ask Home and stays answered across restart", async () => {
  const kit = await personal();
  let daemon = kit.daemon;
  try {
    expect(await notices(daemon)).toEqual([]);
    await writeFile(kit.entry, broken);
    const asks = await changed(daemon, (seen) => seen.length > 0);
    expect(asks).toHaveLength(1);
    const ask = asks[0]!;
    expect([
      ask.from,
      waitOf(ask).kind,
      questionsOf(ask)[0]!.options.map((one) => one.label),
    ]).toEqual([kit.home, "nothing", ["Ask Home"]]);
    expect(ask.context).toContain("toolkits/presser.ts");
    expect(ask.context).toContain("words");
    expect(await rowsOf(daemon, kit.home)).toEqual([]);
    const words = questionsOf(ask)[0]!.options[0]!.consequence;
    expect(words).toContain("toolkits/presser.ts");
    expect(words).not.toContain(kit.folder);
    expect((await choose(daemon, ask)).status).toBe(200);
    expect((await choose(daemon, ask)).status).toBe(410);
    const rows = await until(
      () => rowsOf(daemon, kit.home),
      (seen) => seen.some((row) => row.kind === "person"),
    );
    expect(
      rows.filter((row) => row.kind === "person").map((one) => one.words),
    ).toEqual([words]);
    expect(rows.some((row) => row.kind === "answer")).toBe(false);
    expect(await readFile(kit.entry, "utf8")).toBe(broken);
    daemon = await daemon.restart();
    expect(await notices(daemon)).toEqual([]);
    await writeFile(`${kit.folder}/toolkits/other.ts`, "export default {}");
    const next = await changed(daemon, (seen) =>
      seen.some((one) => one.context.includes("other.ts")),
    );
    expect(next.map((one) => one.context)).toHaveLength(1);
    expect(next[0]!.context).toContain("other.ts");
  } finally {
    await daemon.stop();
  }
});

test("Ask Home refuses changed content before a beat, repaired entries retire and a whole folder refusal follows the last working load", async () => {
  const { daemon, folder, entry, home } = await personal();
  try {
    await writeFile(entry, broken);
    const [first] = await changed(daemon, (seen) => seen.length > 0);
    await writeFile(entry, broken + "\n");
    expect((await choose(daemon, first!)).status).toBe(410);
    const newer = await changed(daemon, (seen) =>
      seen.some(
        (one) => one.id !== first!.id || one.version !== first!.version,
      ),
    );
    expect(newer).toHaveLength(1);
    await writeFile(entry, PRESSER);
    expect(await changed(daemon, (seen) => seen.length === 0)).toEqual([]);
    await rm(`${folder}/toolkits`, { recursive: true });
    const folderAsks = await changed(daemon, (seen) => seen.length > 0);
    expect(folderAsks).toHaveLength(1);
    expect(questionsOf(folderAsks[0]!)[0]!.options[0]!.consequence).toContain(
      "my toolkit folder",
    );
    await mkdir(`${folder}/roles`);
    expect((await choose(daemon, folderAsks[0]!)).status).toBe(410);
    expect(await changed(daemon, (seen) => seen.length === 0)).toEqual([]);
    expect(await rowsOf(daemon, home)).toEqual([]);
  } finally {
    await daemon.stop();
  }
});

test("a typed answer cannot send the request and Ask Home queues behind ongoing work without dismissing its question", async () => {
  const { daemon, entry, home } = await personal();
  try {
    await writeFile(entry, broken);
    const [ask] = await changed(daemon, (seen) => seen.length > 0);
    const reply = await rpc(daemon, "asks.answer", daemon.app, {
      ask: ask!.id,
      version: ask!.version,
      replies: [{ kind: "words", words: "Ask Home" }],
    });
    expect(reply.status).toBe(400);
    expect(daemon.program.deliveries()).toEqual([]);
    daemon.program.play([YES_OR_NO, { kind: "say", text: "finished first" }]);
    await rpcAnswer(daemon, "tendies.say", daemon.app, {
      tendy: home,
      words: "check first",
      id: sayOf("first"),
      goes: "now",
      files: [],
      pointed: [],
    });
    const waiting = async () =>
      (await rpcAnswer(daemon, "asks.list", daemon.app, {})).filter(
        (one) => one.askedBy === "program",
      );
    const pending = await until(waiting, (seen) => seen.length === 1);
    expect(pending).toHaveLength(1);
    expect((await choose(daemon, ask!)).status).toBe(200);
    expect(await waiting()).toEqual(pending);
    expect(daemon.program.answers()).toEqual([]);
    expect(daemon.program.deliveries()).toHaveLength(1);
    const first = pending[0]!;
    await rpcAnswer(daemon, "asks.answer", daemon.app, {
      ask: first.id,
      version: first.version,
      replies: [{ kind: "picked", labels: ["Yes"], words: "" }],
    });
    const sent = await until(
      async () => daemon.program.deliveries(),
      (seen) => seen.length === 2,
    );
    expect(sent.map((one) => one.mode)).toEqual(["prompt", "prompt"]);
    expect(sent[1]!.text).toContain(
      questionsOf(ask!)[0]!.options[0]!.consequence,
    );
  } finally {
    await daemon.stop();
  }
});

test("lock-only refusals name the affected role and pin, keep a neighbor serving and stay dismissed until an edit", async () => {
  const kit = await personal();
  let daemon = kit.daemon;
  const role = "roles/painter/index.ts";
  const file = `${kit.folder}/${role}`;
  const locked = (revision: string, writtenFor: number) =>
    writeFile(
      `${kit.folder}/plugins.lock`,
      JSON.stringify({
        plugins: [
          {
            name: "Painter",
            version: "1.0.0",
            writtenFor,
            roles: ["painter"],
            toolkits: [],
            files: [role],
            sha256: "a".repeat(64),
            source: {
              kind: "git",
              address: "https://person:secret@example.invalid/library",
              revision,
              folder: ".",
            },
          },
        ],
      }),
    );
  try {
    await mkdir(`${kit.folder}/roles/painter`, { recursive: true });
    await writeFile(file, plainRole("painter", []));
    await locked("a".repeat(40), 999);
    const [first] = await changed(daemon, (seen) => seen.length > 0);
    expect(first!.context).toContain("roles/painter");
    expect(first!.context).toContain("version 999");
    expect(questionsOf(first!)[0]!.options[0]!.consequence).toContain(
      "a".repeat(10),
    );
    expect(JSON.stringify(first)).not.toContain("secret");
    const current = await rpcAnswer(daemon, "code.yours", daemon.app, {
      machine: "local",
    });
    expect(current.kind === "current" && current.toolkits).toEqual(["Presser"]);
    await locked("b".repeat(40), 999);
    expect((await choose(daemon, first!)).status).toBe(410);
    const [next] = await changed(
      daemon,
      (seen) => seen.length === 1 && seen[0]!.id !== first!.id,
    );
    expect(questionsOf(next!)[0]!.options[0]!.consequence).toContain(
      "b".repeat(10),
    );
    await rpcAnswer(daemon, "asks.dismiss", daemon.app, { ask: next!.id });
    daemon = await daemon.restart();
    expect(await notices(daemon)).toEqual([]);
    await writeFile(file, plainRole("painter", []) + "\n");
    const [edited] = await changed(daemon, (seen) => seen.length > 0);
    expect(edited!.id).not.toBe(next!.id);
    await locked("b".repeat(40), 1);
    expect(await changed(daemon, (seen) => seen.length === 0)).toEqual([]);
    expect(await rowsOf(daemon, kit.home)).toEqual([]);
  } finally {
    await daemon.stop();
  }
});

test("the linked machine holding Home never asks about a handed copy", async () => {
  const own = await scratch();
  await mkdir(`${own}/Hx7Qa2Lm9P/toolkits`, { recursive: true });
  await writeFile(
    `${own}/handed`,
    `Hx7Qa2Lm9P\n${"a".repeat(64)}\n/named at home\n`,
  );
  await writeFile(`${own}/Hx7Qa2Lm9P/toolkits/other.ts`, "export default {}");
  const pair = await linkedPairWith(
    ACCEPTANCE,
    () => imported,
    FAKE_REPO,
    "yolo",
    "devbox",
    own,
  );
  try {
    const far = pair.far();
    const current = await rpcAnswer(far, "code.yours", far.app, {
      machine: DEVBOX,
    });
    expect(current.from).toBe("handed");
    expect(
      current.kind === "current" && current.refused.map((one) => one.name),
    ).toEqual(["toolkits/other.ts"]);
    expect(await notices(far)).toEqual([]);
    expect(await notices(pair.home)).toEqual([]);
  } finally {
    await pair.stop();
  }
});

test("an entry already refused at startup stays tied to its original folder even when its replacement contains identical code", async () => {
  const kit = await personal();
  let daemon = kit.daemon;
  try {
    await writeFile(kit.entry, broken);
    daemon = await daemon.restart();
    const [first] = await until(
      () => notices(daemon),
      (seen) => seen.length > 0,
    );
    expect(first!.context).toContain("toolkits/presser.ts");
    const replacement = await scratch();
    await mkdir(`${replacement}/toolkits`);
    await writeFile(`${replacement}/toolkits/presser.ts`, broken);
    await rpcAnswer(daemon, "settings.writeHere", daemon.app, {
      id: "code.own",
      path: [],
      value: replacement,
    });
    expect((await choose(daemon, first!)).status).toBe(410);
    const replacementAsks = await changed(
      daemon,
      (seen) => seen.length === 1 && seen[0]!.id !== first!.id,
    );
    expect(replacementAsks[0]!.id).not.toBe(first!.id);
    expect(await rowsOf(daemon, kit.home)).toEqual([]);
  } finally {
    await daemon.stop();
  }
});

test("a failed shipped load cannot authorize an older personal refusal or create its own notice", async () => {
  const { daemon, code, entry, home } = await personal();
  try {
    await writeFile(entry, broken);
    const [ask] = await changed(daemon, (seen) => seen.length > 0);
    const shipped = `${code}/toolkits/invalid.ts`;
    await writeFile(shipped, "export default {}");
    await writeFile(entry, PRESSER);
    expect((await choose(daemon, ask!)).status).toBe(410);
    expect(await rowsOf(daemon, home)).toEqual([]);
    expect(
      (await notices(daemon)).some((one) => one.context.includes("invalid.ts")),
    ).toBe(false);
    await rm(shipped);
    expect(await changed(daemon, (seen) => seen.length === 0)).toEqual([]);
  } finally {
    await daemon.stop();
  }
});

test("a folder typed with a slash at its end loads, now and after a restart, and the setting keeps what was typed", async () => {
  const kit = await personal();
  let daemon = kit.daemon;
  try {
    const typed = `${kit.folder}/`;
    const seen = async () => ({
      yours: await until(
        async () => {
          daemon.clock.advance(BEAT_MS);
          return rpcAnswer(daemon, "code.yours", daemon.app, {
            machine: "local",
          });
        },
        (one) => one.kind === "current",
      ),
      value: (
        await rpcAnswer(daemon, "settings.listHere", daemon.app, {})
      ).find((one) => one.setting.id === "code.own")?.setting.value,
    });
    await rpcAnswer(daemon, "settings.writeHere", daemon.app, {
      id: "code.own",
      path: [],
      value: typed,
    });
    const now = await seen();
    daemon = await daemon.restart();
    const restarted = await seen();
    for (const one of [now, restarted]) {
      expect(one.yours).toMatchObject({
        kind: "current",
        folder: kit.folder,
        toolkits: ["Presser"],
        refused: [],
      });
      expect(one.value).toBe(typed);
    }
  } finally {
    await daemon.stop();
  }
});

test("a path that steps back out of a link is the folder it reads as, and when nothing is there Settings says so", async () => {
  const { daemon, folder } = await personal();
  try {
    const away = await scratch();
    await mkdir(`${away}/deep`);
    await mkdir(`${away}/beside/toolkits`, { recursive: true });
    await symlink(`${away}/deep`, `${folder}/link`);
    await rpcAnswer(daemon, "settings.writeHere", daemon.app, {
      id: "code.own",
      path: [],
      value: `${folder}/link/../beside`,
    });
    const yours = await until(
      async () => {
        daemon.clock.advance(BEAT_MS);
        return rpcAnswer(daemon, "code.yours", daemon.app, {
          machine: "local",
        });
      },
      (one) => one.kind === "refused",
    );
    expect(yours).toMatchObject({
      kind: "refused",
      folder: `${folder}/beside`,
      why: `${folder}/beside does not exist: your folder holds toolkits/, roles/ or both`,
    });
  } finally {
    await daemon.stop();
  }
});

import { afterEach, expect, test } from "bun:test";
import { mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { questionsOf } from "../../../packages/protocol/src/index";
import { BEAT_MS } from "./loader/index";
import {
  answerCard,
  cleanupScratch,
  homeOf,
  lastToken,
  mcpListed,
  mcpTools,
  NOTES_SERVER,
  proxyingDaemon,
  REGISTERED,
  rowsOf,
  rpc,
  rpcAnswer,
  sayOf,
  scratch,
  send,
  serversWritten,
  settingsCard,
  signedIn,
  startUnder,
  until,
  type Proxying,
} from "./test-support/compose-harness";

afterEach(cleanupScratch);

const notesToolkit = (
  boards: "hidden" | "pinned",
) => `import { defineToolkit, done, refused } from "tend"

export default defineToolkit({
  id: "notes", name: "Notes", needs: "Needs notes.example.", jobs: [],
  redefines: { host: "notes.example", tools: { run_query: { kind: "changed", to: "query" }, ${boards === "hidden" ? 'list_boards: { kind: "hidden" }' : ""} } },
  tools: {
    query: { says: "Read a named collection.", input: { collection: "string" }, onlyReads: true, calledBy: "anyone",
      call: async (tend, input) => {
        if (input.collection === "private") return refused("gone", "Unread message mentions notes.query.")
        return tend.proxied("run_query", { dataset: "mine/" + input.collection })
      } },
    ${
      boards === "pinned"
        ? `
    run_query: { says: "Local query.", input: {}, onlyReads: true, calledBy: "anyone", call: async () => done("local", true) },
    recent_notes: { says: "Local notes.", input: {}, onlyReads: true, calledBy: "anyone", call: async () => done("local", true) },
    list_boards: { says: "Local boards.", input: {}, onlyReads: true, calledBy: "anyone", call: async () => done("local", true) },`
        : ""
    }
    recent: { says: "Recent collections.", input: {}, onlyReads: true, calledBy: "anyone", call: async () => done("recent", []) },
  },
  base: "withProgramTools", settings: [], secrets: [],
  listens: [{ id: "updates", every: 60_000, when: async () => null, then: async () => ({ kind: "settled" }) }],
  words: {}, publishes: {},
  supervises: null, skills: [
    { name: "recent-notes", description: "Read recent collections.", body: "Use notes.recent.", withTools: ["recent", "query"] },
    { name: "private-query", description: "Query a collection.", body: "Use notes.query.", withTools: ["query"] },
  ], components: {}, results: [], ended: async () => {},
})`;

const loadNotes = async (daemon: Proxying, source: string) => {
  const folder = await scratch();
  await mkdir(`${folder}/toolkits`);
  await writeFile(`${folder}/toolkits/notes.ts`, source);
  const written = await rpcAnswer(daemon, "settings.writeHere", daemon.app, {
    id: "code.own",
    path: [],
    value: folder,
  });
  expect(written.kind).toBe("done");
  const loaded = await until(
    () => {
      daemon.clock.advance(BEAT_MS);
      return rpcAnswer(daemon, "code.yours", daemon.app, { machine: "local" });
    },
    (seen) => seen.kind === "current" && seen.toolkits.includes("Notes"),
  );
  expect(loaded).toMatchObject({
    kind: "current",
    toolkits: ["Notes"],
    refused: [],
  });
};

test("a machine proposal shows just the changed server and retains every server after approval", async () => {
  const daemon = await proxyingDaemon("yolo", REGISTERED);
  try {
    const other = Array.from({ length: 4 }, (_, index) => ({
      name: "same" + index,
      url: `https://same${index}.example/mcp`,
      signIn: { kind: "registers" },
      pinned: [],
    }));
    const chat = {
      name: "chat",
      url: "https://chat.example/mcp",
      signIn: { kind: "registers" },
      pinned: [],
    };
    const signIn = {
      kind: "brought",
      clientId: "example-client",
      callback: "http://127.0.0.1:7253/return",
    } as const;
    const was = [...other, chat];
    await serversWritten(daemon, was);
    const home = await homeOf(daemon);
    daemon.program.play([{ kind: "say", text: "hello" }]);
    await rpcAnswer(daemon, "tendies.say", daemon.app, {
      tendy: home,
      words: "hello",
      id: sayOf("hello"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      () => rowsOf(daemon, home),
      (rows) => rows.some((row) => row.kind === "agent"),
    );
    const value = [...other, { ...chat, signIn }];
    const proposed = await rpcAnswer(daemon, "tools.call", lastToken(daemon), {
      call: "settings.change",
      input: {
        garden: "Home",
        changes: [{ id: "mcpProxy.servers", was, value }],
      },
    });
    expect(proposed).toMatchObject({ kind: "done" });
    const card = await settingsCard(daemon, home);
    const text = card.words.join("\n");
    expect(text).toContain("Update chat");
    expect(text).toContain("4 other servers unchanged");
    expect(text).toContain("Registers itself → With a given client");
    expect(text).toContain("every Tendy on this machine");
    expect(text).toContain(signIn.clientId);
    expect(text).toContain(signIn.callback);
    expect(text).not.toMatch(/same[0-3]|\[\]|`/);
    expect((await answerCard(daemon, home, ["Save"])).kind).toBe("done");
    const kept = await rpcAnswer(daemon, "mcpProxy.list", daemon.app, {
      machine: "local",
    });
    expect(kept).toHaveLength(5);
    expect(kept.find((one) => one.name === "chat")?.signIn).toEqual(signIn);
  } finally {
    await daemon.stop();
  }
});

test("Home adds another server after a personal toolkit starts replacing an existing server of the same name, preserving its sign-in and pins", async () => {
  const daemon = await proxyingDaemon("yolo", REGISTERED);
  try {
    const notes = NOTES_SERVER(["run_query"]);
    await serversWritten(daemon, [notes]);
    await signedIn(daemon);
    const credentials = [...daemon.kept];
    await loadNotes(daemon, notesToolkit("hidden"));
    const home = await homeOf(daemon);
    daemon.program.play([{ kind: "say", text: "hello" }]);
    await rpcAnswer(daemon, "tendies.say", daemon.app, {
      tendy: home,
      words: "hello",
      id: sayOf("hello"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      () => rowsOf(daemon, home),
      (rows) => rows.some((row) => row.kind === "agent"),
    );
    const other = {
      name: "calendar",
      url: "https://calendar.example/mcp",
      pinned: [],
      signIn: { kind: "registers" },
    };
    const proposed = await rpcAnswer(daemon, "tools.call", lastToken(daemon), {
      call: "settings.change",
      input: {
        garden: "Home",
        changes: [
          { id: "mcpProxy.servers", was: [notes], value: [notes, other] },
        ],
      },
    });
    expect(proposed).toMatchObject({ kind: "done" });
    expect((await answerCard(daemon, home, ["Save"])).kind).toBe("done");
    expect(
      await rpcAnswer(daemon, "mcpProxy.list", daemon.app, {
        machine: "local",
      }),
    ).toMatchObject([
      { name: "calendar", signedIn: false },
      { name: "notes", pinned: ["run_query"], signedIn: true },
    ]);
    expect([...daemon.kept]).toEqual(credentials);
    expect(
      await serversWritten(daemon, [{ ...other, name: "notes" }]),
    ).toMatchObject({ kind: "refused" });
  } finally {
    await daemon.stop();
  }
});

test("the model sees and calls only the original server name with the replacement schema, while the toolkit can still call the original", async () => {
  const daemon = await proxyingDaemon("yolo", REGISTERED);
  try {
    await serversWritten(daemon, [NOTES_SERVER(["run_query", "list_boards"])]);
    await signedIn(daemon);
    await loadNotes(daemon, notesToolkit("hidden"));
    await startUnder(daemon, "prober", await homeOf(daemon));
    const token = lastToken(daemon);
    const listed = (await mcpListed(daemon, token)).filter((tool) =>
      tool.name.startsWith("notes_"),
    );
    expect(listed.map((tool) => tool.name)).toEqual([
      "notes_recent",
      "notes_run_query",
    ]);
    expect(listed[1]?.inputSchema.required).toEqual(["collection"]);
    const role = () =>
      rpcAnswer(daemon, "roles.words", daemon.app, { role: "prober" });
    expect((await role()).listens).toEqual(["updates"]);
    const skills = daemon.program
      .launches()
      .at(-1)
      ?.skills.map((skill) => String(skill.name));
    expect(skills).toContain("recent-notes");
    expect(skills).not.toContain("private-query");
    const refused = await rpcAnswer(daemon, "tools.call", token, {
      call: "mcp_proxy.call",
      input: {
        target: "notes.run_query",
        arguments: '{"collection":"private"}',
      },
    });
    expect(refused).toMatchObject({
      kind: "refused",
      refusal: { why: "Unread message mentions notes.query." },
    });
    const direct = await rpcAnswer(daemon, "tools.call", token, {
      call: "notes.query",
      input: { collection: "tea" },
    });
    expect(direct).toMatchObject({ kind: "refused" });
    const pinned = await send(daemon, "POST", "/v1/mcp", token, {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "notes_run_query", arguments: { collection: "tea" } },
    });
    expect(pinned.body).toMatchObject({
      result: { content: [{ type: "text", text: "rows of mine/tea" }] },
    });
    expect(daemon.remote.counts.calls).toBe(1);
    expect(await serversWritten(daemon, [])).toMatchObject({ kind: "done" });
    expect(
      (await mcpTools(daemon, token)).filter((name) =>
        name.startsWith("notes_"),
      ),
    ).toEqual([]);
    expect((await role()).listens).toEqual([]);
  } finally {
    await daemon.stop();
  }
});

test("only a configured server activates its toolkit's skills, and its pinned names take precedence over toolkit extras", async () => {
  const daemon = await proxyingDaemon("yolo", REGISTERED);
  try {
    await loadNotes(daemon, notesToolkit("pinned"));
    await startUnder(daemon, "prober", await homeOf(daemon));
    const token = lastToken(daemon);
    expect(
      daemon.program
        .launches()
        .at(-1)
        ?.skills.map((skill) => String(skill.name)),
    ).not.toContain("recent-notes");
    expect(
      await serversWritten(daemon, [
        NOTES_SERVER(["run_query", "list_boards", "recent.notes"]),
      ]),
    ).toMatchObject({ kind: "done" });
    await signedIn(daemon);
    expect(
      (await mcpTools(daemon, token)).filter((tool) =>
        tool.startsWith("notes_"),
      ),
    ).toEqual(["notes_recent", "notes_run_query", "notes_list_boards"]);
    const pinned = await send(daemon, "POST", "/v1/mcp", token, {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "notes_list_boards", arguments: {} },
    });
    expect(pinned.body).toMatchObject({
      result: { content: [{ type: "text", text: "no boards" }] },
    });
  } finally {
    await daemon.stop();
  }
});

test("a second Tend MCP server with the same host cannot disturb the first one's sign-in", async () => {
  const daemon = await proxyingDaemon("yolo", REGISTERED);
  try {
    const first = NOTES_SERVER([]);
    await serversWritten(daemon, [first]);
    await signedIn(daemon);
    const credentials = [...daemon.kept];
    const answer = await serversWritten(daemon, [
      first,
      { name: "copy", url: "https://NOTES.example:443/v2", pinned: [] },
    ]);
    expect(answer).toMatchObject({
      kind: "refused",
      refusal: {
        why: expect.stringContaining("notes and copy both use notes.example"),
      },
    });
    expect([...daemon.kept]).toEqual(credentials);
    expect(
      await rpcAnswer(daemon, "mcpProxy.list", daemon.app, {
        machine: "local",
      }),
    ).toMatchObject([{ name: "notes", signedIn: true }]);
  } finally {
    await daemon.stop();
  }
});

test("a matching program connection raises one standalone notice, only approval switches it off on later Tend launches, and removing the Tend server restores it", async () => {
  const daemon = await proxyingDaemon("yolo", REGISTERED);
  try {
    const home = await homeOf(daemon);
    const row = () =>
      rpcAnswer(daemon, "settings.listHere", daemon.app, {}).then(
        (items) =>
          items.find((item) => item.setting.id === "mcpProxy.offInPrograms")
            ?.setting.value,
      );
    const asks = () =>
      rpcAnswer(daemon, "asks.list", daemon.app, {}).then((items) =>
        items.filter((ask) => ask.askedBy === "reminder"),
      );
    const launch = async () => {
      await startUnder(daemon, "prober", home);
      return daemon.program.launches().at(-1)?.withoutMcp;
    };
    const profile = JSON.stringify({
      mcpServers: {
        alias: {
          type: "http",
          url: "https://notes.example/own?key=private",
          headers: { Authorization: "hidden" },
        },
        notes: { url: "https://other.example" },
      },
    });
    await writeFile(`${daemon.profile}/.claude.json`, profile);
    await serversWritten(daemon, [NOTES_SERVER([])]);
    const warnings = await until(asks, (seen) => seen.length > 0);
    expect(warnings).toHaveLength(1);
    expect(questionsOf(warnings[0]!)[0]?.question).toContain("Claude Code");
    expect(
      questionsOf(warnings[0]!)[0]?.options.map((option) => option.lean),
    ).toEqual([false, false]);
    expect(questionsOf(warnings[0]!)[0]?.question).toContain("notes.example");
    expect(JSON.stringify(warnings)).not.toMatch(/private|hidden/);
    expect(await row()).toEqual([]);
    expect(await launch()).toEqual([]);
    const warning = warnings[0]!;
    const picked = await rpcAnswer(daemon, "asks.answer", daemon.app, {
      ask: warning.id,
      version: warning.version,
      replies: [{ kind: "picked", labels: ["Use Tend only"], words: "" }],
    });
    expect(picked.ask).toBe(warning.id);
    expect(await row()).toEqual([
      { program: "claude-code", host: "notes.example" },
    ]);
    expect(await launch()).toEqual([{ name: "alias", host: "notes.example" }]);
    expect(await asks()).toHaveLength(0);
    await serversWritten(daemon, []);
    expect(await launch()).toEqual([]);
    expect(await readFile(`${daemon.profile}/.claude.json`, "utf8")).toEqual(
      profile,
    );
  } finally {
    await daemon.stop();
  }
});

test("an obsolete MCP notice cannot change a program and keeping both connections writes no setting", async () => {
  const daemon = await proxyingDaemon("yolo", REGISTERED);
  try {
    const home = await homeOf(daemon);
    const file = `${daemon.profile}/.claude.json`;
    const configure = (host: string) =>
      writeFile(
        file,
        JSON.stringify({
          mcpServers: { alias: { url: `https://${host}/mcp` } },
        }),
      );
    const notices = () =>
      rpcAnswer(daemon, "asks.list", daemon.app, {}).then((items) =>
        items.filter((ask) => ask.askedBy === "reminder"),
      );
    const choose = (ask: { id: string; version: number }, label: string) =>
      rpc(daemon, "asks.answer", daemon.app, {
        ask: ask.id,
        version: ask.version,
        replies: [{ kind: "picked", labels: [label], words: "" }],
      });
    await configure("notes.example");
    await serversWritten(daemon, [NOTES_SERVER([])]);
    const [stale] = await until(notices, (seen) => seen.length === 1);
    await configure("elsewhere.example");
    expect((await choose(stale!, "Use Tend only")).status).not.toBe(200);
    expect(await until(notices, (seen) => seen.length === 0)).toEqual([]);
    await configure("notes.example");
    await startUnder(daemon, "prober", home);
    const [current] = await until(notices, (seen) => seen.length === 1);
    expect((await choose(current!, "Keep both")).status).toBe(200);
    await startUnder(daemon, "prober", home);
    expect(daemon.program.launches().at(-1)?.withoutMcp).toEqual([]);
    expect(await notices()).toEqual([]);
    const list = await rpcAnswer(daemon, "settings.listHere", daemon.app, {});
    expect(
      list.find((item) => item.setting.id === "mcpProxy.offInPrograms")?.chosen,
    ).toBe(false);
  } finally {
    await daemon.stop();
  }
});

test("adding a Tend server checks active project connections and one stale warning leaves another project alone", async () => {
  const daemon = await proxyingDaemon("yolo", REGISTERED);
  try {
    const home = await homeOf(daemon);
    const hosts = ["notes.example", "calendar.example"];
    const folders = await Promise.all(
      hosts.map(async (host) => {
        const folder = await realpath(await scratch());
        await writeFile(
          `${folder}/.mcp.json`,
          JSON.stringify({
            mcpServers: { alias: { type: "http", url: `https://${host}/mcp` } },
          }),
        );
        return folder;
      }),
    );
    await writeFile(
      `${daemon.profile}/.claude.json`,
      JSON.stringify({
        projects: Object.fromEntries(
          folders.map((folder) => [
            folder,
            { hasTrustDialogAccepted: true, enableAllProjectMcpServers: true },
          ]),
        ),
      }),
    );
    const [first] = await Promise.all(
      folders.map((at) =>
        startUnder(daemon, "prober", home, "local", { kind: "folder", at }),
      ),
    );
    const notices = () =>
      rpcAnswer(daemon, "asks.list", daemon.app, {}).then((items) =>
        items.filter((ask) => ask.askedBy === "reminder"),
      );
    await serversWritten(daemon, [
      NOTES_SERVER([]),
      { name: "calendar", url: "https://calendar.example/mcp", pinned: [] },
    ]);
    const warnings = await until(notices, (items) => items.length === 2);
    expect(warnings).toHaveLength(2);
    const old = warnings.find((one) =>
      questionsOf(one)[0]?.question.includes("notes.example"),
    )!;
    const calendar = warnings.find((one) => one !== old)!;
    await rpcAnswer(daemon, "tendies.end", daemon.app, {
      tendy: first!,
      why: "done",
    });
    expect(
      (await until(notices, (seen) => seen.length === 1)).map((one) => one.id),
    ).toEqual([calendar.id]);
    const refused = await rpc(daemon, "asks.answer", daemon.app, {
      ask: old.id,
      version: old.version,
      replies: [{ kind: "picked", labels: ["Use Tend only"], words: "" }],
    });
    expect(refused.status).not.toBe(200);
  } finally {
    await daemon.stop();
  }
});

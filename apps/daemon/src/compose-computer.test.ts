import { afterEach, expect, test } from "bun:test";
import { cp, readFile, writeFile } from "node:fs/promises";
import { fakeProcesses } from "../../../packages/world/src/fake";
import { calmMac, playMac } from "../../../toolkits/computer/fixtures";
import {
  ACCEPTANCE,
  cleanupScratch,
  FAKE_REPO,
  homeOf,
  linkedPairOn,
  linesOf,
  listedOn,
  mcpCalled,
  mcpListed,
  realBuild,
  ROOT,
  rpc,
  scratch,
  SDK,
  send,
  shaping,
  startOn,
  tendyToken,
  unshaped,
} from "./test-support/compose-harness";

afterEach(cleanupScratch);

const FOLDER = "/Applications/Tend.app/Contents/MacOS";

test("Tendies on both sides of a link use the person's Mac by name, and never Tend's own window", async () => {
  const code = await scratch();
  await cp(ACCEPTANCE, code, { recursive: true });
  await cp(`${ROOT}/toolkits/computer`, `${code}/toolkits/computer`, {
    recursive: true,
    filter: (path) => !/(\.test|fixtures)\.ts$/.test(path),
  });
  // A role from before computer.windows and computer.look.
  await writeFile(
    `${code}/roles/older.ts`,
    (await readFile(`${code}/roles/builder.ts`, "utf8"))
      .replace(/id: "builder"/, 'id: "older"')
      .replace(
        /tools: \[[^\]]*\]/,
        'tools: ["computer.screen", "computer.move"]',
      ),
  );
  const onMac = fakeProcesses();
  const mac = playMac(
    onMac,
    FOLDER,
    { screen: true, accessibility: true },
    calmMac,
  );
  const ran = new Set<string>();
  shaping.world = (world, machine) => {
    const isMac = (program: string) => {
      if (!program.startsWith(FOLDER)) return false;
      ran.add(machine.kind);
      return true;
    };
    return {
      ...world,
      program: `${FOLDER}/tend-daemon`,
      processes: {
        ...world.processes,
        run: (cmd, signal) =>
          (isMac(cmd.program) ? onMac : world.processes).run(cmd, signal),
        pipe: (cmd) => (isMac(cmd.program) ? onMac : world.processes).pipe(cmd),
      },
    };
  };
  const pair = await linkedPairOn(
    code,
    (under) => realBuild(`${under}/builds`, SDK),
    FAKE_REPO,
    "yolo",
    "dialing",
  ).finally(unshaped);
  try {
    const home = await homeOf(pair.home);
    const granted = await rpc(pair.home, "settings.write", pair.home.app, {
      tendy: home,
      id: "roles.carry",
      path: [],
      value: [{ role: "builder", toolkit: "computer" }],
    });
    expect(granted.status).toBe(200);
    const far = await startOn(pair.home, home, "devbox", "yolo");
    await listedOn(pair.home, far);
    const near = await startOn(pair.home, home, "local", "yolo");
    const older = await rpc(pair.home, "tendies.start", pair.home.app, {
      name: null,
      role: "older",
      parent: home,
      brief: "",
      machine: "local",
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
    });
    expect(older.body).toMatchObject({ kind: "done" });
    expect(
      (await mcpListed(pair.home, tendyToken(pair.home, 1)))
        .map((tool) => tool.name)
        .filter((name) => name.startsWith("computer_"))
        .sort(),
    ).toEqual(["computer_move", "computer_screen"]);
    const listings = [];
    for (const [daemon, tendy] of [
      [pair.far(), far],
      [pair.home, near],
    ] as const) {
      const token = tendyToken(daemon, 0);
      const tools = (await mcpListed(daemon, token)).filter((tool) =>
        tool.name.startsWith("computer_"),
      );
      listings.push(tools);
      expect(
        await mcpCalled(daemon, token, "computer_windows", {}),
      ).toMatchObject({
        done: {
          windows: [
            { window: 7, app: "Notes", title: "Shopping" },
            { window: 9, app: "Notes", title: "Recipes" },
          ],
        },
      });
      const response = await send(daemon, "POST", "/v1/mcp", token, {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "computer_look", arguments: { window: 7 } },
      });
      expect(response.body).toMatchObject({
        result: {
          content: [
            { type: "text" },
            { type: "image", mimeType: "image/jpeg", data: "/9j/2Q==" },
          ],
        },
      });
      const click = { element: "s00000001:1" };
      // Home's next listing is held back, and a click changes nothing in one, so it is answered all the same.
      if (daemon !== pair.home) pair.holdListings();
      expect(
        await mcpCalled(daemon, token, "computer_click", {
          ...click,
          window: 7,
        }),
      ).toMatchObject({ kind: "done" });
      pair.letListingsGo();
      const { name } = (await linesOf(pair.home)).find(
        (one) => one.id === tendy,
      )!;
      expect(JSON.stringify(mac.rows.at(-1))).toContain(
        `${name} is working in Notes in the background`,
      );
      expect(
        (
          await mcpCalled(daemon, token, "computer_click", {
            ...click,
            window: 8,
          })
        ).kind,
      ).toBe("refused");
      await mcpCalled(daemon, token, "computer_giveBack", {});
    }
    expect(listings[0]).toEqual(listings[1]);
    expect(listings[0]!.map((tool) => tool.name).sort()).toEqual(
      [
        "windows",
        "screen",
        "move",
        "look",
        "open",
        "click",
        "type",
        "key",
        "set",
        "menu",
        "scroll",
        "drag",
        "takeOver",
        "giveBack",
      ]
        .map((name) => `computer_${name}`)
        .sort(),
    );
    expect(
      mac.asked.flatMap((one) =>
        one.tool === "click" ? [one.input.session] : [],
      ),
    ).toEqual([far, near]);
    expect(mac.misfits).toEqual([]);
    expect([...ran]).toEqual(["dialing"]);
  } finally {
    await pair.stop();
  }
});

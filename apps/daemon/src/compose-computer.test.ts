import { afterEach, expect, test } from "bun:test";
import { cp } from "node:fs/promises";
import type { Json } from "../../../packages/protocol/src/index";
import { done } from "../../../packages/tend/src/answers";
import {
  ACCEPTANCE,
  cleanupScratch,
  FAKE_REPO,
  homeOf,
  linkedPairOn,
  listedOn,
  mcpCalled,
  mcpListed,
  realBuild,
  ROOT,
  rpc,
  said,
  scratch,
  SDK,
  send,
  shaping,
  startOn,
  tendyToken,
  unshaped,
} from "./test-support/compose-harness";

afterEach(cleanupScratch);

test("the same MCP tools return an inline image and act on the person's Mac from either side of a link", async () => {
  const code = await scratch();
  await cp(ACCEPTANCE, code, { recursive: true });
  await cp(`${ROOT}/toolkits/computer`, `${code}/toolkits/computer`, {
    recursive: true,
    filter: (path) => !path.endsWith(".test.ts"),
  });
  const ran: [string, Json][] = [];
  const image = btoa("\xff\xd8\xff" + "A".repeat(262_500) + "\xff\xd9");
  shaping.world = (world, machine) => ({
    ...world,
    program: "/test/tend-daemon",
    processes: {
      ...world.processes,
      run: async (cmd, signal) => {
        if (cmd.program !== "/test/tend-computer")
          return world.processes.run(cmd, signal);
        const input = JSON.parse(new TextDecoder().decode(cmd.stdin));
        ran.push([machine.kind, input]);
        return said(
          input.action === "screen"
            ? JSON.stringify({
                width: 1280,
                height: 800,
                target: "front",
                image,
              })
            : "posted",
        );
      },
    },
  });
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
    await startOn(pair.home, home, "local", "yolo");
    const listings = [];
    for (const daemon of [pair.far(), pair.home]) {
      const token = tendyToken(daemon, 0);
      const tools = (await mcpListed(daemon, token)).filter((tool) =>
        tool.name.startsWith("computer_"),
      );
      expect(tools.map((tool) => tool.name).sort()).toEqual([
        "computer_click",
        "computer_drag",
        "computer_key",
        "computer_move",
        "computer_screen",
        "computer_scroll",
        "computer_type",
      ]);
      listings.push(tools);
      const response = await send(daemon, "POST", "/v1/mcp", token, {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "computer_screen", arguments: {} },
      });
      const { result } = response.body as {
        result: {
          content: [
            { text: string },
            { type: string; mimeType: string; data: string },
          ];
        };
      };
      expect(result.content[1]).toEqual({
        type: "image",
        mimeType: "image/jpeg",
        data: image,
      });
      const { frame } = JSON.parse(result.content[0].text);
      const input = { frame, x: 9, y: 48, count: 1, button: "left" };
      expect(await mcpCalled(daemon, token, "computer_click", input)).toEqual(
        done("posted", "click"),
      );
      expect(
        (await mcpCalled(daemon, token, "computer_click", input)).kind,
      ).toBe("refused");
    }
    expect(listings[0]).toEqual(listings[1]);
    expect(ran).toEqual(
      [0, 1].flatMap(() => [
        ["dialing", { action: "screen" }],
        [
          "dialing",
          {
            action: "click",
            target: "front",
            x: 9,
            y: 48,
            count: 1,
            button: "left",
          },
        ],
      ]),
    );
  } finally {
    await pair.stop();
  }
});

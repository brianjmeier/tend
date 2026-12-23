import { expect, test } from "bun:test";

import { howEnded, servesTend } from "./real";

const soon = (): Promise<void> => Bun.sleep(5);

test("whatever else holds the port is never asked, so neither its answers nor its silence hold a start up", async () => {
  let asked = 0;
  const other = Bun.listen({
    hostname: "0.0.0.0",
    port: 0,
    socket: {
      data: () => {
        asked += 1;
      },
    },
  });
  try {
    const serves = await servesTend(
      `http://127.0.0.1:${other.port}/`,
      async () => "Starting a daemon",
      AbortSignal.timeout(50),
      soon,
    );
    expect({ serves, asked }).toEqual({ serves: false, asked: 0 });
  } finally {
    other.stop(true);
  }
});

test("a start is over once Tend says where it serves and its page is there", async () => {
  let log = "Starting a daemon";
  const page = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: () => new Response('<script src="/src/main.tsx"></script>'),
  });
  const url = page.url.href;
  try {
    const serves = servesTend(
      url,
      async () => log,
      AbortSignal.timeout(1_000),
      async () => {
        log = `${log}\n  Local:   ${url}`;
      },
    );
    expect(await serves).toBe(true);
  } finally {
    await page.stop(true);
  }
});

test("a Tend that ended says how, whether by itself or by a signal", async () => {
  const killed = Bun.spawn(["sleep", "30"]);
  killed.kill("SIGKILL");
  expect(await howEnded(killed)).toBe("ended by SIGKILL");
  const quit = Bun.spawn(["sh", "-c", "exit 3"]);
  expect(await howEnded(quit)).toBe("ended with 3");
});

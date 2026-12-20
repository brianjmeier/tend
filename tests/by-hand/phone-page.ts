export {};

const USAGE = `usage: bun tests/by-hand/phone-page.ts <port> <script>
  port    the port ios_webkit_debug_proxy gave the simulator (9222 when started with -c null:9221,:9222)
  script  JavaScript run in the phone app's page; its value is printed, a promise awaited`;

const WAIT_MS = 15_000;
const TARGET_MS = 1_000;

type Frame = {
  readonly id?: number;
  readonly method?: string;
  readonly params?: Record<string, unknown>;
  readonly result?: Record<string, unknown>;
  readonly error?: unknown;
};

const fail = (why: string): never => {
  process.stderr.write(`${why}\n`);
  process.exit(1);
};

const [port, script, ...rest] = process.argv.slice(2);
if (port === undefined || script === undefined || rest.length > 0) fail(USAGE);

const listed = (await fetch(`http://127.0.0.1:${port}/json`).then(
  (response) => response.json(),
  () => null,
)) as
  | readonly { readonly url: string; readonly webSocketDebuggerUrl: string }[]
  | null;
const page = listed?.find((one) => one.url.startsWith("tauri://"));
if (page === undefined)
  fail(
    `no phone app page on port ${port}: is the app open and the proxy started?`,
  );

const socket = new WebSocket(page!.webSocketDebuggerUrl);
const frames: Frame[] = [];
const waking = new Set<() => void>();
socket.addEventListener("message", (event) => {
  frames.push(JSON.parse(String(event.data)) as Frame);
  const woken = [...waking];
  waking.clear();
  woken.forEach((one) => one());
});
await new Promise((resolve, reject) => {
  socket.addEventListener("open", resolve, { once: true });
  socket.addEventListener("error", reject, { once: true });
});

const heard = async <T>(
  look: () => T | undefined,
  ms: number,
): Promise<T | undefined> => {
  const ends = performance.now() + ms;
  let seen = look();
  while (seen === undefined && performance.now() < ends) {
    await Promise.race([
      new Promise<void>((resolve) => waking.add(resolve)),
      Bun.sleep(ends - performance.now()),
    ]);
    seen = look();
  }
  return seen;
};

const unwrapped = (): Frame[] =>
  frames.flatMap((frame) =>
    frame.method === "Target.dispatchMessageFromTarget"
      ? [JSON.parse(String(frame.params?.message)) as Frame]
      : [frame],
  );

const targetId = await heard(
  () =>
    frames.find((frame) => frame.method === "Target.targetCreated")?.params
      ?.targetInfo as { readonly targetId: string } | undefined,
  TARGET_MS,
);

const sent = (
  id: number,
  method: string,
  params: Record<string, unknown>,
): void => {
  const inner = { id, method, params };
  socket.send(
    JSON.stringify(
      targetId === undefined
        ? inner
        : {
            id,
            method: "Target.sendMessageToTarget",
            params: {
              targetId: targetId.targetId,
              message: JSON.stringify(inner),
            },
          },
    ),
  );
};

type Answered = {
  readonly result: {
    readonly value?: unknown;
    readonly objectId?: string;
    readonly description?: string;
  };
  readonly wasThrown?: boolean;
};

const answerTo = async (id: number): Promise<Answered> => {
  const answer = await heard(
    () =>
      unwrapped().find(
        (frame) =>
          frame.id === id &&
          (frame.result?.result !== undefined || frame.error !== undefined),
      ),
    WAIT_MS,
  );
  if (answer === undefined)
    return fail(`the page did not answer within ${WAIT_MS / 1000} seconds`);
  if (answer.error !== undefined)
    return fail(`the page refused the script: ${JSON.stringify(answer.error)}`);
  const result = answer.result as Answered;
  if (result.wasThrown === true)
    return fail(
      `the script threw: ${result.result.description ?? JSON.stringify(result.result)}`,
    );
  return result;
};

sent(1, "Runtime.evaluate", {
  expression: `(async () => JSON.stringify((await (${script})) ?? null))()`,
  returnByValue: false,
});
const promised = await answerTo(1);
sent(2, "Runtime.awaitPromise", {
  promiseObjectId: promised.result.objectId,
  returnByValue: true,
});
const settled = await answerTo(2);
socket.close();
process.stdout.write(`${String(settled.result.value)}\n`);

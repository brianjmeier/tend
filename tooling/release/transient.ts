import { leave, start } from "./gate";

/** Shared runners meet throttled registries and mirrors caught mid-sync. Retry only those. */
const TRANSIENT: readonly (readonly [string, RegExp])[] = [
  [
    "Maven Central throttled a download",
    /Could not (GET|HEAD) 'https:\/\/repo[.]maven[.]apache[.]org\/maven2\/[^']+'[.] Received status code 429 from server/,
  ],
  [
    "An image registry throttled this runner",
    /\/token[^ ]*: 429 Too Many Requests|\/v2\/[^ ]+\/(manifests|blobs)\/[^ ]*: 429 Too Many Requests|toomanyrequests: /,
  ],
  [
    "An Ubuntu mirror was mid-sync",
    /File has unexpected size \([0-9]+ != [0-9]+\)[.] Mirror sync in progress[?]/,
  ],
  ["A package mirror served a file mid-sync", /Hash Sum mismatch/],
  [
    "An Android SDK download arrived broken",
    /An error occurred while preparing SDK package .*: Error reading Zip content/,
  ],
];

export const transientCause = (said: string): string | null =>
  TRANSIENT.find(([, sign]) => sign.test(said))?.[0] ?? null;

export type Attempt = { readonly code: number; readonly said: string };

/** The exit code of the last attempt, once one worked, failed for good or ran out. */
export const attempted = async (
  attempt: () => Promise<Attempt>,
  sleep: (ms: number) => Promise<unknown>,
  say: (words: string) => void,
): Promise<number> => {
  for (const seconds of [20, 60]) {
    const { code, said } = await attempt();
    const cause = code === 0 ? null : transientCause(said);
    if (cause === null) return code;
    say(`${cause}. Retrying in ${seconds} seconds.`);
    await sleep(seconds * 1000);
  }
  return (await attempt()).code;
};

/** Run a command as if it ran by itself, keeping what it says to tell why it failed. */
const running = async (command: readonly string[]): Promise<Attempt> => {
  const child = start(() =>
    Bun.spawn([...command], {
      env: process.env,
      stdio: ["inherit", "pipe", "pipe"],
    }),
  );
  let said = "";
  const pass = async (
    from: ReadableStream<Uint8Array>,
    to: NodeJS.WriteStream,
  ) => {
    const words = new TextDecoder();
    for await (const part of from) {
      to.write(part);
      said += words.decode(part, { stream: true });
    }
  };
  await Promise.all([
    pass(child.stdout, process.stdout),
    pass(child.stderr, process.stderr),
  ]);
  return { code: await child.exited, said };
};

export const retried = (command: readonly string[]): Promise<number> =>
  attempted(() => running(command), Bun.sleep, console.error);

export const retrying = async (command: readonly string[]): Promise<void> => {
  const code = await retried(command);
  if (code !== 0)
    throw new Error(`${command.slice(0, 2).join(" ")} ended with ${code}`);
};

if (import.meta.main) {
  const command = process.argv.slice(2);
  if (command.length === 0) {
    console.error("usage: bun tooling/release/transient.ts <command>...");
    process.exit(2);
  }
  await leave(await retried(command));
}

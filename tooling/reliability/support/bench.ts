import assert from "node:assert/strict";
import { follow, type Daemon } from "./daemon";
// Keep a client connected while turns are in flight, as when the app is open.
// This measures stream delivery and client decoding, without rendering a page.
export async function observed<T>(
  daemon: Daemon,
  run: (onWaves: () => void) => Promise<T>,
) {
  const stream = await follow(daemon, 180_000);
  let closing = false;
  let updates = 0;
  const pump = async () => {
    await stream.next();
    while (!closing) {
      await stream.next();
      updates++;
    }
  };
  const ended = pump().then(
    () => null,
    (error: unknown) => (closing ? null : { error }),
  );
  let result: T;
  try {
    result = await run(() => {
      updates = 0;
    });
  } finally {
    closing = true;
    stream.close();
  }
  const failure = await ended;
  if (failure) throw failure.error;
  assert(
    updates > 0,
    "No board stream updates during or after the measured turns",
  );
  return { ...result, updates };
}

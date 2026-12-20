import { expect } from "bun:test";

export const turn = (): Promise<void> =>
  new Promise<void>((resolve) => setTimeout(resolve, 0));

export const settle = async (): Promise<void> => {
  for (let at = 0; at < 50; at += 1) await turn();
};

export const waitFor = async <T>(
  read: () => T,
  holds: (seen: T) => boolean,
): Promise<T> => {
  for (let at = 0; at < 2_000 && !holds(read()); at += 1) await turn();
  return read();
};

export const eventually = async <T>(
  read: () => T,
  expected: T,
): Promise<void> => {
  await waitFor(read, (seen) => Bun.deepEquals(seen, expected));
  expect(read()).toEqual(expected);
};

export type Turns = Map<string, Promise<unknown>>;

/** Runs work once whatever else took a turn under the key has settled. */
export const inTurn = async <T>(
  turns: Turns,
  key: string,
  work: () => Promise<T>,
): Promise<T> => {
  while (turns.has(key)) await turns.get(key);
  const turn = work();
  turns.set(
    key,
    turn.then(
      () => turns.delete(key),
      () => turns.delete(key),
    ),
  );
  return turn;
};

export type Turns = Map<string, Promise<unknown>>;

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

import type { Stashes } from "../src/composer/stash";

export const FOLDED_BUBBLE = JSON.stringify({
  open: false,
  width: 1 / 3,
  height: 1,
});

export const foldedIfBubble = (key: string): string | null =>
  key.startsWith("tend.bubble.") ? FOLDED_BUBBLE : null;

export const bubblesFolded: Stashes = (key) => ({
  read: () => foldedIfBubble(key),
  write: () => {},
});

export const memoryStashes = (): Stashes => {
  const stashed = new Map<string, string>();
  return (key) => ({
    read: () => stashed.get(key) ?? foldedIfBubble(key),
    write: (text) => void stashed.set(key, text),
  });
};

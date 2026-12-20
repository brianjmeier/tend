import type { Stashes } from "../src/composer/stash";
import { COMMENTS_SEEN_KEY } from "../src/comments/dots";
import { bubbleKey } from "../src/descriptions/drawn";
import type { ScreenKind } from "../src/screen/screen";
import type { Scene } from "./timeline";

export const sceneStashes = (
  scene: Pick<Scene, "bubbles" | "read">,
  screen: ScreenKind | null,
): Stashes => {
  const places = new Map<string, string>([
    ...scene.bubbles.map(
      (bubble) =>
        [
          bubbleKey(bubble.tendy),
          JSON.stringify(screen === "phone" ? bubble.keptOnPhone : bubble.kept),
        ] as const,
    ),
    [
      COMMENTS_SEEN_KEY,
      JSON.stringify(
        Object.fromEntries(
          scene.read.map((thread) => [thread.id, thread.replies.length]),
        ),
      ),
    ],
  ]);
  return (key) => ({
    read: () => places.get(key) ?? null,
    write: (text) => void places.set(key, text),
  });
};

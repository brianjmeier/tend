import { Loader } from "../kit/loader";
import { useLeafPhrase, type Leaves } from "./use-leaf-phrase";

export { LEAF_PHRASES, ROTATE_EVERY_MS, type Leaves } from "./use-leaf-phrase";

const busyWords = (word: string): string =>
  `${word.charAt(0).toUpperCase()}${word.slice(1)}…`;

export function TailLoader({
  word,
  still,
  leaves,
}: {
  readonly word: string;
  readonly still: boolean;
  readonly leaves: Leaves;
}) {
  const phrase = useLeafPhrase(word, still, leaves);
  return (
    <div
      role="status"
      aria-label={word}
      className="flex h-6 items-center gap-2"
      data-tail-loader=""
    >
      <Loader />
      <span
        aria-hidden="true"
        className="font-mono text-fact text-faint"
        data-leaf-phrase=""
      >
        {still ? busyWords(word) : phrase}
      </span>
    </div>
  );
}

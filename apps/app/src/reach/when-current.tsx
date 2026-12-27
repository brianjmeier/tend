import {
  createContext,
  useContext,
  useEffect,
  useSyncExternalStore,
  type ReactNode,
} from "react";

import type { TendyId } from "../../../../packages/protocol/src/index";
import type { Draft } from "../comments/book";
import { slotName } from "../composer/attachments";
import type { Outbox } from "../conversation/outbox";
import type { Travel } from "../conversation/outgoing";

/** What the person wrote that this device still holds. */
export type Written = {
  readonly outbox: Pick<Outbox, "open" | "lane" | "watch" | "version">;
  readonly comments: readonly Draft[];
};

/** Whether the gardens drawn here are the computer's own, or a copy that was kept and what was written beside it. */
export type Standing =
  { readonly kind: "current" } | ({ readonly kind: "kept" } & Written);

export const CURRENT: Standing = { kind: "current" };

export const Current = createContext<Standing>(CURRENT);

const STANDS: Readonly<Record<Travel["kind"], string>> = {
  held: "Waits to be sent",
  paused: "Paused",
  sending: "Being sent",
  retrying: "Waits to be sent",
  failed: "Not delivered",
  accepted: "Sent",
  waits: "Waits to be sent",
};

function WrittenHere({
  tendy,
  written: { outbox, comments },
}: {
  readonly tendy: TendyId;
  readonly written: Written;
}) {
  useSyncExternalStore(outbox.watch, outbox.version);
  useEffect(() => outbox.open(tendy), [outbox, tendy]);
  const all = [
    ...outbox.lane(tendy).map(({ id, words, slots, travel }) => ({
      id,
      words: [words, ...slots.map(slotName)].filter(Boolean).join("\n"),
      stands: STANDS[travel.kind],
    })),
    ...comments
      .filter((one) => one.tendy === tendy)
      .map(({ id, body }) => ({
        id,
        words: body,
        stands: "Comment not sent yet",
      })),
  ];
  return all.length === 0 ? null : (
    <ul
      aria-label="Written here"
      className="m-0 flex w-full max-w-[40ch] list-none flex-col gap-3 p-0 text-left"
    >
      {all.map(({ id, words, stands }) => (
        <li
          key={id}
          className="rounded-pane bg-turn px-3 py-2 text-prose text-ink"
        >
          <span className="block whitespace-pre-wrap [overflow-wrap:anywhere]">
            {words}
          </span>
          <span className="mt-1 block text-meta text-muted">{stands}</span>
        </li>
      ))}
    </ul>
  );
}

/** Starts a chat or a board only once the gardens are current: what reads or saves never starts from a kept copy. */
export function WhenCurrent({
  tendy,
  opens,
  children,
}: {
  readonly tendy: TendyId;
  readonly opens: string;
  readonly children: () => ReactNode;
}) {
  const standing = useContext(Current);
  if (standing.kind === "current") return children();
  return (
    <div
      data-waits-here={tendy}
      className="flex min-h-0 flex-1 flex-col items-center justify-center gap-5 overflow-y-auto bg-paper px-6 py-8 text-center"
    >
      <p role="status" className="m-0 max-w-[40ch] text-row-title text-muted">
        {opens} opens when the computer answers.
      </p>
      <WrittenHere tendy={tendy} written={standing} />
    </div>
  );
}

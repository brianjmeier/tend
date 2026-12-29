import { decodeWith, list, text, type Tend } from "tend";

import { absentOr, shape } from "../github/facts";

export const TICKETS_CLOSED = "tickets.closed";

export type Closing = { readonly kind: string; readonly of: string | null };

export type Closed = { readonly ticket: string; readonly closing: Closing };

type Title = { readonly ticket: string; readonly title: string };

export type ClosedRead =
  | {
      readonly kind: "read";
      readonly closed: readonly Closed[];
      readonly titles: readonly Title[];
    }
  | { readonly kind: "refused"; readonly why: string };

const closedShape = shape<{
  readonly closed: readonly Closed[];
  readonly titles: readonly Title[];
}>({
  titles: absentOr(list(shape<Title>({ ticket: text, title: text })), []),
  closed: list(
    shape<Closed>({
      ticket: text,
      closing: shape<Closing>({ kind: text, of: absentOr(text, null) }),
    }),
  ),
});

export const howOf = (closing: Closing): string =>
  closing.of === null ? closing.kind : `a ${closing.kind} of ${closing.of}`;

export const closedOf = async (
  tend: Tend,
  tickets: readonly string[],
): Promise<ClosedRead> => {
  const answer = await tend.call(TICKETS_CLOSED, { tickets: [...tickets] });
  if (answer.kind === "refused")
    return {
      kind: "refused",
      why: `${TICKETS_CLOSED} was refused: ${answer.refusal.why}`,
    };
  if (answer.kind === "queued")
    return {
      kind: "refused",
      why: `${TICKETS_CLOSED} waits to be let through`,
    };
  const read = decodeWith(closedShape, answer.done);
  if (read.kind === "refused")
    return {
      kind: "refused",
      why: `${TICKETS_CLOSED} did not answer as Tend reads it (${read.why})`,
    };
  return {
    kind: "read",
    titles: read.value.titles,
    closed: read.value.closed.map((one) => ({
      ticket: one.ticket.toUpperCase(),
      closing: {
        kind: one.closing.kind,
        of: one.closing.of === null ? null : one.closing.of.toUpperCase(),
      },
    })),
  };
};

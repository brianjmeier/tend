import { createContext, useContext, useEffect, useState } from "react";

import type {
  WholePart,
  WholeSegment,
} from "../../../../packages/protocol/src/index";

export const DETAIL_BYTES = 8 * 1024 * 1024;

export type WholeRead =
  | { readonly kind: "read"; readonly segment: WholeSegment }
  | { readonly kind: "refused"; readonly why: string };

export type Wholes = {
  readonly read: (
    row: number,
    part: WholePart,
    from: number,
  ) => Promise<WholeRead>;
};

export type Whole =
  | { readonly kind: "whole"; readonly text: string }
  | { readonly kind: "refused"; readonly why: string };

export const WholesContext = createContext<Wholes | null>(null);

export const useWholes = (): Wholes => {
  const wholes = useContext(WholesContext);
  if (wholes === null)
    throw new Error("a transcript is drawn inside a WholesContext");
  return wholes;
};

export type SegmentRead = { readonly kind: "reading" } | WholeRead;

export const useWholeSegment = (
  wholes: Wholes,
  row: number,
  part: WholePart,
  offset: number,
): SegmentRead => {
  const [read, setRead] = useState<SegmentRead>({ kind: "reading" });
  useEffect(() => {
    let active = true;
    setRead({ kind: "reading" });
    void wholes.read(row, part, offset).then((answer) => {
      if (active) setRead(answer);
    });
    return () => {
      active = false;
    };
  }, [wholes, row, part, offset]);
  return read;
};

export const wholeOf = async (
  wholes: Wholes,
  row: number,
  part: WholePart,
): Promise<Whole> => {
  const pieces: string[] = [];
  let from: number | null = 0;
  while (from !== null) {
    const read = await wholes.read(row, part, from);
    if (read.kind === "refused") return read;
    pieces.push(read.segment.text);
    from = read.segment.next;
  }
  return { kind: "whole", text: pieces.join("") };
};

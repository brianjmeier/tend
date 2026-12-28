import { concat } from "./seal";

const HEAD_BYTES = 12;
const QUOTE = 0x22;
const BACKSLASH = 0x5c;
const COLON = 0x3a;
const MINUS = 0x2d;
const NAME = /^[A-Za-z]+$/;
const NUMBER = /-?[\d.eE+-]+/y;
const EMPTIED = /""|0/g;

/** The most any part of a packed first line may come to. */
export const PART_BOUND = 32 * 1024 * 1024;

/** A line of JSON taken apart: its frame, with every text and number emptied, and what was in them, a line for each. */
export type Apart = { readonly frame: string; readonly values: string };

const quoteAfter = (line: string, at: number): number => {
  let end = at;
  while (true) {
    end = line.indexOf('"', end + 1);
    let slashes = 0;
    while (line.charCodeAt(end - 1 - slashes) === BACKSLASH) slashes += 1;
    if (slashes % 2 === 0) return end;
  }
};

/**
 * Packing makes a line shorter when two things in it are alike, and whoever
 * carries the line sees how long it is. So only the frame may be packed. It
 * holds how things nest, true, false and null, and the names that are Tend's
 * own. Every text, every number and any other name is among the values, which
 * cross as they are.
 */
export const takenApart = (
  line: string,
  isOwn: (name: string) => boolean,
): Apart => {
  const values: string[] = [];
  let frame = "";
  let kept = 0;
  let at = 0;
  const empty = (value: string, end: number, left: string): void => {
    frame += line.slice(kept, at) + left;
    values.push(value);
    kept = end;
    at = end;
  };
  while (at < line.length) {
    const code = line.charCodeAt(at);
    if (code === QUOTE) {
      const end = quoteAfter(line, at);
      const text = line.slice(at + 1, end);
      const isName = line.charCodeAt(end + 1) === COLON;
      if (isName && NAME.test(text) && isOwn(text)) at = end + 1;
      else empty(text, end + 1, '""');
    } else if (code === MINUS || (code >= 0x30 && code <= 0x39)) {
      NUMBER.lastIndex = at;
      const number = NUMBER.exec(line)![0];
      empty(number, at + number.length, "0");
    } else at += 1;
  }
  return { frame: frame + line.slice(kept), values: values.join("\n") };
};

export const putTogether = ({ frame, values }: Apart): string => {
  const each = values.split("\n");
  let at = 0;
  const line = frame.replace(EMPTIED, (left) => {
    const value = each[at]!;
    at += 1;
    return left === "0" ? value : `"${value}"`;
  });
  if (at !== each.length)
    throw new Error("a packed line has not as many values as places");
  return line;
};

export type Packed = {
  /** The frame, deflated. */
  readonly bytes: Uint8Array;
  /** How long the frame is once unpacked. */
  readonly length: number;
  readonly values: Uint8Array;
};

/** How a packed stream starts: how long the packed frame is, how long it is unpacked, how long the values are, then the frame and the values. */
export const packedFirst = ({ bytes, length, values }: Packed): Uint8Array => {
  const head = new Uint8Array(HEAD_BYTES);
  const says = new DataView(head.buffer);
  says.setUint32(0, bytes.length);
  says.setUint32(4, length);
  says.setUint32(8, values.length);
  return concat(head, bytes, values);
};

export type PackedFirst = {
  readonly packed: Packed;
  readonly rest: Uint8Array;
};

/** Takes a packed stream as it comes, and gives its first line and what follows it once that line is all here. A line that says it is longer than one may be is not waited for. */
export const packedReader = (): ((
  bytes: Uint8Array,
) => PackedFirst | "unusable" | null) => {
  let held = new Uint8Array();
  return (bytes) => {
    held = concat(held, bytes);
    if (held.length < HEAD_BYTES) return null;
    const says = new DataView(held.buffer);
    const packed = says.getUint32(0);
    const length = says.getUint32(4);
    const values = says.getUint32(8);
    if (length === 0 || Math.max(packed, length, values) > PART_BOUND)
      return "unusable";
    const from = HEAD_BYTES + packed;
    const end = from + values;
    return held.length < end
      ? null
      : {
          packed: {
            bytes: held.subarray(HEAD_BYTES, from),
            length,
            values: held.subarray(from, end),
          },
          rest: held.subarray(end),
        };
  };
};

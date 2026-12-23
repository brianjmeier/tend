import { deflateSync, inflateRawSync } from "node:zlib";
import type { Box, Part } from "./desk";

// Aileron, which its maker put in the public domain (CC0), at 15 pixels:
// the width of each letter from space to ~, then 18 rows of 16 dots for each.
const LETTERS = inflateRawSync(
  Buffer.from(
    "lVZPT9RAFH/QLrTdBTdozMYQaGUVTDgUNLomKx3ZhGBiCEdNDBl2DcboYRMT48Gwc+TAgY/CRxg14ezRIx/Bj+Cv067bTqcF3g/a2c6b92be37GsGddteFat5rqWbdVcz03JsvBw5jzPq7tuvW47rjtXr3t1fPDcedf1aljj1BwXsPFnOfYceNzabM1xGrOOg3mHbkQsB0qfWVpLUU0e3aO7FNEd4NiwwqYGLdEqPaAu3rPAB3qGka3JGcq34i19oRmalbf4Pf82D6Sua4s4dnlIkTiklwBGJaeqoiYQkv8fIdCkrPkEScjgQMLBlV6G7yZygGNapCd0v0SjozBK39chCV2iZO7vjXycp1bm9Cw9U1FPl/o0oJ6ycQ+jPr7o1MC3NryYhU5LtAIfWcAM+FvQOzLyBOCYx/8UuAfwsk4zwDwt0CYsPBLTFEOnSPnpGOtjOfGuuyX7OUjPZuYZYf009NnKV4mtinE4wPpB+n5p3PMWrJbMRZDYoyODLt1HZZGb/85KYsOCjeNYbmBURqPMs4w4PBVbvIURGWLjiLZT+zTTbCrSLdniz84/n++e7Z6/Ot+75BTKZS1+5lE3Fugx7BPQoWBA0aeB8EUgkncy0mmZNgSX47znckMsk1GOBBiAt0lOJJJcj/7XhUhczeOb9iOT/fQkY9iPXC44Ve1DIZLjUYHHAJ2mM9gGTDEGqyFr2rSOuYcAsk1crat49jDsDDvDtf313+tn7bPVs9XmSsHxIeuwNbbO2uwhW2EBC2DrEn/BNiBZ4a/U3xV21uXIKjkBxvEvk5xAhKo3TQkuTPsZSZvsK2qdL7IIjHLiGD+EP1YQ9QvQuIgs0OmX3TsdnB6dtE/af57sd/dbw9ZQ54llbGJ9A7gLWeiGhXP9EHHdfgodi2nfcQwxPyUslctJdR6iumbnO8Yo9PGdct1SpNmXdNO4IrRyHJclci4NnXIR94g2IrZ/g7vMsVYt+TXXJbVsCbri3Nky3iUOMp2wT99L5PQxG3NvG3rllEKU66gvKuSMlJxiLg+Vhr+FmxsZ8ierK1LPLe1c79TZJ6i+H5p1MSMkSY1jh17TG+x/SLsY7VxDitmD3y8/hNvNCUw8V51rYuexT819Wfe7yQK6TxNP5+lNenes8lcHVmGwTlwPXtM3MtXnbxUZOKbJqXcM8ZzWF/qJ2feqI3S0PB3TRXjh7/mf+Ef2iD1HZTXy0Gfc9DvAGvZ8UaIrjuNYVxeaWur2yQu5m9wN45sW1zJ5ckvnKiYmN/bqPql3TJ677fsZqWX0lfZyv/8B",
    "base64",
  ),
);
const FIRST = 32;
const COUNT = 95;
const TALL = 18;
const WIDE = 16;

const INK = 20;
const LINE = 130;
const FILL = 226;
const PAPER = 250;
export const TITLE_BAR = 30;

const indexOf = (letter: string): number => {
  const at = letter.charCodeAt(0) - FIRST;
  return at >= 0 && at < COUNT ? at : "?".charCodeAt(0) - FIRST;
};

const widthOf = (words: string): number =>
  [...words].reduce((sum, letter) => sum + LETTERS[indexOf(letter)]!, 0);

const canvas = (width: number, height: number) => {
  const dots = new Uint8Array(width * height).fill(PAPER);
  const dot = (x: number, y: number, tone: number): void => {
    if (x >= 0 && y >= 0 && x < width && y < height) dots[y * width + x] = tone;
  };
  const fill = ([left, top, w, h]: Box, tone: number): void => {
    for (let y = top; y < top + h; y += 1)
      for (let x = left; x < left + w; x += 1) dot(x, y, tone);
  };
  const box = ([left, top, w, h]: Box, inside: number): void => {
    fill([left, top, w, h], LINE);
    fill([left + 1, top + 1, w - 2, h - 2], inside);
  };
  const write = (words: string, left: number, top: number, tone = INK) => {
    let x = left;
    for (const letter of words) {
      const at = indexOf(letter);
      for (let row = 0; row < TALL; row += 1) {
        const from = COUNT + (at * TALL + row) * 2;
        const bits = (LETTERS[from]! << 8) | LETTERS[from + 1]!;
        for (let column = 0; column < WIDE; column += 1)
          if ((bits >> (WIDE - 1 - column)) & 1)
            dot(x + column, top + row, tone);
      }
      x += LETTERS[at]!;
    }
  };
  return { dots, fill, box, write };
};

const paintPart = (
  { fill, box, write }: ReturnType<typeof canvas>,
  { role, name, value, at, off, hint, secure }: Part,
): void => {
  const [left, top, width, height] = at;
  const middle = top + Math.floor((height - TALL) / 2);
  const tone = off === true ? LINE : INK;
  switch (role) {
    case "AXStaticText":
      return write(value ?? name, left, middle);
    case "AXTextArea":
    case "AXTextField": {
      write(name, left, top - TALL - 2);
      box(at, 255);
      const held = value ?? "";
      const shown = secure === true ? "*".repeat(held.length) : held;
      return shown === ""
        ? write(hint ?? "", left + 8, middle, LINE)
        : write(shown, left + 8, middle);
    }
    case "AXPopUpButton":
      write(name, left, top - TALL - 2);
      box(at, FILL);
      write(value ?? "", left + 8, middle);
      return write("v", left + width - 18, middle);
    case "AXCheckBox": {
      box([left, middle, 18, 18], 255);
      if (value === "1") fill([left + 4, middle + 4, 10, 10], INK);
      return write(name, left + 26, middle);
    }
    case "AXMenuItem":
      box(at, 255);
      return write(name, left + 8, middle);
    default:
      box(at, FILL);
      return write(
        name,
        left + Math.max(6, Math.floor((width - widthOf(name)) / 2)),
        middle,
        tone,
      );
  }
};

const chunk = (kind: string, data: Uint8Array): Buffer => {
  const body = Buffer.concat([Buffer.from(kind, "latin1"), data]);
  const framed = Buffer.alloc(body.length + 8);
  framed.writeUInt32BE(data.length, 0);
  body.copy(framed, 4);
  framed.writeUInt32BE(Bun.hash.crc32(body), body.length + 4);
  return framed;
};

const png = (dots: Uint8Array, width: number, height: number): Buffer => {
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head[8] = 8;
  const lines = Buffer.alloc((width + 1) * height);
  for (let y = 0; y < height; y += 1)
    lines.set(dots.subarray(y * width, (y + 1) * width), y * (width + 1) + 1);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", head),
    chunk("IDAT", deflateSync(lines)),
    chunk("IEND", new Uint8Array()),
  ]);
};

/** One window as a PNG, drawn from the same parts its rows come from. */
export const pictureOf = (
  title: string,
  [width, height]: readonly [number, number],
  parts: readonly Part[],
): Buffer => {
  const drawn = canvas(width, height);
  drawn.fill([0, 0, width, TITLE_BAR], FILL);
  drawn.write(title, Math.floor((width - widthOf(title)) / 2), 6);
  for (const part of parts) if (part.unseen !== true) paintPart(drawn, part);
  return png(drawn.dots, width, height);
};

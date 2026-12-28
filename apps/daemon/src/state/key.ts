import type { NameRefusal } from "../../../../packages/world/src/index";

declare const brand: unique symbol;

export type PartKey = string & { readonly [brand]: "PartKey" };

const isAlphaNum = (code: number): boolean =>
  (code >= 97 && code <= 122) || (code >= 48 && code <= 57);

const isMiddle = (code: number): boolean =>
  isAlphaNum(code) || code === 46 || code === 95 || code === 45;

export const isSegment = (text: string): boolean => {
  const len = text.length;
  if (len === 0) return false;
  if (!isAlphaNum(text.charCodeAt(0))) return false;
  if (len === 1) return true;
  if (!isAlphaNum(text.charCodeAt(len - 1))) return false;
  let prevDot = false;
  for (let i = 1; i < len - 1; i += 1) {
    const code = text.charCodeAt(i);
    if (!isMiddle(code)) return false;
    if (code === 46) {
      if (prevDot) return false;
      prevDot = true;
    } else {
      prevDot = false;
    }
  }
  return true;
};

export const isValidPartKey = (text: string): text is PartKey => {
  const len = text.length;
  if (len === 0) return false;
  let start = 0;
  for (let i = 0; i <= len; i += 1) {
    if (i === len || text.charCodeAt(i) === 47) {
      const segLen = i - start;
      if (segLen === 0) return false;
      if (!isAlphaNum(text.charCodeAt(start))) return false;
      if (segLen > 1) {
        if (!isAlphaNum(text.charCodeAt(i - 1))) return false;
        let prevDot = false;
        for (let j = start + 1; j < i - 1; j += 1) {
          const code = text.charCodeAt(j);
          if (!isMiddle(code)) return false;
          if (code === 46) {
            if (prevDot) return false;
            prevDot = true;
          } else {
            prevDot = false;
          }
        }
      }
      start = i + 1;
    }
  }
  return true;
};

export const parsePartKey = (text: string): PartKey | NameRefusal =>
  isValidPartKey(text) ? text : { kind: "refused", name: "part key", text };

export const isPartKey = (found: PartKey | NameRefusal): found is PartKey =>
  typeof found === "string";

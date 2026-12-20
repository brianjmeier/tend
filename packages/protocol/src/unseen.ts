const UNSEEN =
  /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Variation_Selector}\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000\u115F\u2800\u3164\uFFA0]|\u034F|\u1160|\u17B4|\u17B5/gu;

const coded = (character: string): string =>
  Array.from(
    { length: character.length },
    (_, at) =>
      `\\u${character.charCodeAt(at).toString(16).toUpperCase().padStart(4, "0")}`,
  ).join("");

export const unseenEscaped = (text: string): string =>
  text.replace(UNSEEN, coded);

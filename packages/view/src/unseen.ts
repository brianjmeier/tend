const UNSEEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}   -   　͏ᅟᅠ឴឵᠋-᠏⠀ㅤ︀-️ﾠ\u{E0100}-\u{E01EF}]/gu

const coded = (character: string): string =>
  Array.from({ length: character.length }, (_, at) => `\\u${character.charCodeAt(at).toString(16).toUpperCase().padStart(4, "0")}`).join("")

export const unseenEscaped = (text: string): string => text.replace(UNSEEN, coded)

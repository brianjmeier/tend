export const shownKey = (words: string): string =>
  new Bun.CryptoHasher("sha256").update(words).digest("hex").slice(0, 16);
